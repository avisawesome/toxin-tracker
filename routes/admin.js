// routes/admin.js
// Admin API routes with authentication and CRUD operations
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const router = express.Router();

// Authentication middleware
function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).json({ error: 'Access token required' });
    }

    const JWT_SECRET = req.app.locals.JWT_SECRET;
    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) {
            return res.status(403).json({ error: 'Invalid or expired token' });
        }
        req.user = user;
        next();
    });
}

// Role-based access control
function requireRole(roles) {
    return (req, res, next) => {
        if (!Array.isArray(roles)) {
            roles = [roles];
        }
        if (!roles.includes(req.user.role)) {
            return res.status(403).json({ error: 'Insufficient permissions' });
        }
        next();
    };
}

// Audit logging helper
async function logAudit(pool, userId, tableName, recordId, action, oldValues = null, newValues = null, ipAddress = null) {
    try {
        await pool.execute(`
            INSERT INTO audit_log (user_id, table_name, record_id, action, old_values, new_values, ip_address)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `, [
            userId, 
            tableName, 
            recordId, 
            action, 
            oldValues ? JSON.stringify(oldValues) : null,
            newValues ? JSON.stringify(newValues) : null,
            ipAddress
        ]);
    } catch (error) {
        console.error('Audit logging error:', error);
    }
}

// =============================================
// AUTHENTICATION
// =============================================

// Admin login
router.post('/login', async (req, res) => {
    try {
        const pool = req.app.locals.pool;
        const JWT_SECRET = req.app.locals.JWT_SECRET;
        const { username, password } = req.body;

        if (!username || !password) {
            return res.status(400).json({ error: 'Username and password required' });
        }

        const [rows] = await pool.execute(
            'SELECT * FROM admin_users WHERE username = ? AND is_active = TRUE',
            [username]
        );

        if (rows.length === 0) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        const user = rows[0];
        const validPassword = await bcrypt.compare(password, user.password_hash);

        if (!validPassword) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        // Update last login
        await pool.execute(
            'UPDATE admin_users SET last_login = NOW() WHERE user_id = ?',
            [user.user_id]
        );

        // Generate JWT token
        const token = jwt.sign(
            { user_id: user.user_id, username: user.username, role: user.role },
            JWT_SECRET,
            { expiresIn: process.env.JWT_EXPIRY || '8h' }
        );

        // Log successful login
        await logAudit(pool, user.user_id, 'admin_users', user.user_id, 'INSERT', null, { login_time: new Date() }, req.ip);

        res.json({
            token,
            user: {
                user_id: user.user_id,
                username: user.username,
                full_name: user.full_name,
                email: user.email,
                role: user.role
            }
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// =============================================
// DASHBOARD STATS
// =============================================

router.get('/stats', authenticateToken, async (req, res) => {
    try {
        const pool = req.app.locals.pool;
        
        const [stats] = await pool.execute(`
            SELECT 
                (SELECT COUNT(*) FROM foods WHERE is_active = TRUE) as totalFoods,
                (SELECT COUNT(*) FROM toxins WHERE is_active = TRUE) as totalToxins,
                (SELECT COUNT(*) FROM food_toxins WHERE safety_level = 'high') as highRiskFoods,
                (SELECT COUNT(*) FROM audit_log WHERE timestamp >= DATE_SUB(NOW(), INTERVAL 7 DAY)) as recentUpdates
        `);

        res.json(stats[0]);
    } catch (error) {
        console.error('Error fetching stats:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// =============================================
// FOODS MANAGEMENT
// =============================================

// Get all foods
router.get('/foods', authenticateToken, async (req, res) => {
    try {
        const pool = req.app.locals.pool;
        
        const [rows] = await pool.execute(`
            SELECT food_id, food_name, common_name, category, serving_size, 
                   serving_weight_grams, description, is_active, created_at, updated_at
            FROM foods 
            ORDER BY food_name ASC
        `);
        res.json(rows);
    } catch (error) {
        console.error('Error fetching foods:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Add new food
router.post('/foods', authenticateToken, requireRole(['admin', 'editor']), async (req, res) => {
    const pool = req.app.locals.pool;
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const {
            food_name,
            common_name,
            category,
            serving_size,
            serving_weight_grams,
            description,
            aliases
        } = req.body;

        if (!food_name || !serving_size) {
            return res.status(400).json({ error: 'Food name and serving size are required' });
        }

        // Insert food
        const [result] = await connection.execute(`
            INSERT INTO foods (food_name, common_name, category, serving_size, serving_weight_grams, description)
            VALUES (?, ?, ?, ?, ?, ?)
        `, [food_name, common_name, category, serving_size, serving_weight_grams, description]);

        const foodId = result.insertId;

        // Insert aliases if provided
        if (aliases && aliases.trim()) {
            const aliasesList = aliases.split(',').map(alias => alias.trim()).filter(alias => alias);
            for (const alias of aliasesList) {
                await connection.execute(
                    'INSERT INTO food_aliases (food_id, alias_name) VALUES (?, ?)',
                    [foodId, alias]
                );
            }
        }

        // Log the action
        await logAudit(pool, req.user.user_id, 'foods', foodId, 'INSERT', null, req.body, req.ip);

        await connection.commit();
        res.status(201).json({ message: 'Food added successfully', food_id: foodId });
    } catch (error) {
        await connection.rollback();
        console.error('Error adding food:', error);
        
        if (error.code === 'ER_DUP_ENTRY') {
            res.status(400).json({ error: 'Food name already exists' });
        } else {
            res.status(500).json({ error: 'Internal server error' });
        }
    } finally {
        connection.release();
    }
});

// Delete food
router.delete('/foods/:id', authenticateToken, requireRole(['admin', 'editor']), async (req, res) => {
    const pool = req.app.locals.pool;
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const foodId = req.params.id;

        // Get food data for audit log
        const [foodRows] = await connection.execute('SELECT * FROM foods WHERE food_id = ?', [foodId]);
        if (foodRows.length === 0) {
            return res.status(404).json({ error: 'Food not found' });
        }

        // Delete food (CASCADE will handle related records)
        await connection.execute('DELETE FROM foods WHERE food_id = ?', [foodId]);

        // Log the action
        await logAudit(pool, req.user.user_id, 'foods', foodId, 'DELETE', foodRows[0], null, req.ip);

        await connection.commit();
        res.json({ message: 'Food deleted successfully' });
    } catch (error) {
        await connection.rollback();
        console.error('Error deleting food:', error);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        connection.release();
    }
});

// =============================================
// TOXINS MANAGEMENT
// =============================================

// Get all toxins
router.get('/toxins', authenticateToken, async (req, res) => {
    try {
        const pool = req.app.locals.pool;
        
        const [rows] = await pool.execute(`
            SELECT toxin_id, toxin_name, chemical_name, unit_of_measurement, 
                   daily_safe_limit, description, health_effects, is_active, created_at
            FROM toxins 
            ORDER BY toxin_name ASC
        `);
        res.json(rows);
    } catch (error) {
        console.error('Error fetching toxins:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Add new toxin
router.post('/toxins', authenticateToken, requireRole(['admin', 'editor']), async (req, res) => {
    try {
        const pool = req.app.locals.pool;
        const {
            toxin_name,
            chemical_name,
            unit_of_measurement,
            daily_safe_limit,
            description,
            health_effects,
            sources
        } = req.body;

        if (!toxin_name || !unit_of_measurement || !daily_safe_limit) {
            return res.status(400).json({ error: 'Toxin name, unit of measurement, and daily safe limit are required' });
        }

        const [result] = await pool.execute(`
            INSERT INTO toxins (toxin_name, chemical_name, unit_of_measurement, daily_safe_limit, description, health_effects, sources)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `, [toxin_name, chemical_name, unit_of_measurement, daily_safe_limit, description, health_effects, sources]);

        // Log the action
        await logAudit(pool, req.user.user_id, 'toxins', result.insertId, 'INSERT', null, req.body, req.ip);

        res.status(201).json({ message: 'Toxin added successfully', toxin_id: result.insertId });
    } catch (error) {
        console.error('Error adding toxin:', error);
        if (error.code === 'ER_DUP_ENTRY') {
            res.status(400).json({ error: 'Toxin name already exists' });
        } else {
            res.status(500).json({ error: 'Internal server error' });
        }
    }
});

// Delete toxin
router.delete('/toxins/:id', authenticateToken, requireRole(['admin', 'editor']), async (req, res) => {
    const pool = req.app.locals.pool;
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const toxinId = req.params.id;

        // Get toxin data for audit log
        const [toxinRows] = await connection.execute('SELECT * FROM toxins WHERE toxin_id = ?', [toxinId]);
        if (toxinRows.length === 0) {
            return res.status(404).json({ error: 'Toxin not found' });
        }

        // Delete toxin (CASCADE will handle related records)
        await connection.execute('DELETE FROM toxins WHERE toxin_id = ?', [toxinId]);

        // Log the action
        await logAudit(pool, req.user.user_id, 'toxins', toxinId, 'DELETE', toxinRows[0], null, req.ip);

        await connection.commit();
        res.json({ message: 'Toxin deleted successfully' });
    } catch (error) {
        await connection.rollback();
        console.error('Error deleting toxin:', error);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        connection.release();
    }
});

// =============================================
// FOOD-TOXIN DATA MANAGEMENT
// =============================================

// Get all food-toxin data
router.get('/food-toxins', authenticateToken, async (req, res) => {
    try {
        const pool = req.app.locals.pool;
        
        const [rows] = await pool.execute(`
            SELECT ft.food_toxin_id, f.food_name, t.toxin_name, t.unit_of_measurement,
                   ft.amount, ft.percent_daily_value, ft.safety_level, ft.data_source,
                   ft.confidence_level, ft.last_tested_date, ft.created_at
            FROM food_toxins ft
            JOIN foods f ON ft.food_id = f.food_id
            JOIN toxins t ON ft.toxin_id = t.toxin_id
            ORDER BY f.food_name, t.toxin_name
        `);
        res.json(rows);
    } catch (error) {
        console.error('Error fetching food-toxin data:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Add new food-toxin data
router.post('/food-toxins', authenticateToken, requireRole(['admin', 'editor']), async (req, res) => {
    try {
        const pool = req.app.locals.pool;
        const {
            food_id,
            toxin_id,
            amount,
            safety_level,
            data_source,
            confidence_level,
            last_tested_date
        } = req.body;

        if (!food_id || !toxin_id || amount === undefined || !safety_level) {
            return res.status(400).json({ error: 'Food, toxin, amount, and safety level are required' });
        }

        // Get toxin info to calculate percent daily value
        const [toxinRows] = await pool.execute(
            'SELECT daily_safe_limit FROM toxins WHERE toxin_id = ?',
            [toxin_id]
        );

        if (toxinRows.length === 0) {
            return res.status(400).json({ error: 'Invalid toxin ID' });
        }

        const dailySafeLimit = toxinRows[0].daily_safe_limit;
        const percentDailyValue = (amount / dailySafeLimit) * 100;

        const [result] = await pool.execute(`
            INSERT INTO food_toxins (food_id, toxin_id, amount, percent_daily_value, safety_level, 
                                   data_source, confidence_level, last_tested_date)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [food_id, toxin_id, amount, percentDailyValue.toFixed(2), safety_level, data_source, confidence_level, last_tested_date || null]);

        // Log the action
        const logData = { ...req.body, percent_daily_value: percentDailyValue.toFixed(2) };
        await logAudit(pool, req.user.user_id, 'food_toxins', result.insertId, 'INSERT', null, logData, req.ip);

        res.status(201).json({ 
            message: 'Food-toxin data added successfully', 
            food_toxin_id: result.insertId,
            percent_daily_value: percentDailyValue.toFixed(2)
        });
    } catch (error) {
        console.error('Error adding food-toxin data:', error);
        if (error.code === 'ER_DUP_ENTRY') {
            res.status(400).json({ error: 'This food-toxin combination already exists' });
        } else {
            res.status(500).json({ error: 'Internal server error' });
        }
    }
});

// Delete food-toxin data
router.delete('/food-toxins/:id', authenticateToken, requireRole(['admin', 'editor']), async (req, res) => {
    const pool = req.app.locals.pool;
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const foodToxinId = req.params.id;

        // Get data for audit log
        const [dataRows] = await connection.execute('SELECT * FROM food_toxins WHERE food_toxin_id = ?', [foodToxinId]);
        if (dataRows.length === 0) {
            return res.status(404).json({ error: 'Food-toxin data not found' });
        }

        // Delete data
        await connection.execute('DELETE FROM food_toxins WHERE food_toxin_id = ?', [foodToxinId]);

        // Log the action
        await logAudit(pool, req.user.user_id, 'food_toxins', foodToxinId, 'DELETE', dataRows[0], null, req.ip);

        await connection.commit();
        res.json({ message: 'Food-toxin data deleted successfully' });
    } catch (error) {
        await connection.rollback();
        console.error('Error deleting food-toxin data:', error);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        connection.release();
    }
});

// =============================================
// USER MANAGEMENT
// =============================================

// Get all users
router.get('/users', authenticateToken, requireRole(['admin']), async (req, res) => {
    try {
        const pool = req.app.locals.pool;
        
        const [rows] = await pool.execute(`
            SELECT user_id, username, email, full_name, role, is_active, created_at, last_login
            FROM admin_users 
            ORDER BY username ASC
        `);
        res.json(rows);
    } catch (error) {
        console.error('Error fetching users:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Add new user
router.post('/users', authenticateToken, requireRole(['admin']), async (req, res) => {
    try {
        const pool = req.app.locals.pool;
        const { username, email, full_name, role, password } = req.body;

        if (!username || !email || !role || !password) {
            return res.status(400).json({ error: 'Username, email, role, and password are required' });
        }

        if (password.length < 6) {
            return res.status(400).json({ error: 'Password must be at least 6 characters long' });
        }

        // Hash password
        const saltRounds = parseInt(process.env.BCRYPT_ROUNDS) || 10;
        const password_hash = await bcrypt.hash(password, saltRounds);

        const [result] = await pool.execute(`
            INSERT INTO admin_users (username, email, full_name, role, password_hash)
            VALUES (?, ?, ?, ?, ?)
        `, [username, email, full_name, role, password_hash]);

        // Log the action (without password)
        const logData = { ...req.body };
        delete logData.password;
        await logAudit(pool, req.user.user_id, 'admin_users', result.insertId, 'INSERT', null, logData, req.ip);

        res.status(201).json({ message: 'User added successfully', user_id: result.insertId });
    } catch (error) {
        console.error('Error adding user:', error);
        if (error.code === 'ER_DUP_ENTRY') {
            res.status(400).json({ error: 'Username or email already exists' });
        } else {
            res.status(500).json({ error: 'Internal server error' });
        }
    }
});

// Delete user
router.delete('/users/:id', authenticateToken, requireRole(['admin']), async (req, res) => {
    const pool = req.app.locals.pool;
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const userId = req.params.id;

        // Don't allow users to delete themselves
        if (userId == req.user.user_id) {
            return res.status(400).json({ error: 'Cannot delete your own account' });
        }

        // Get user data for audit log
        const [userRows] = await connection.execute('SELECT * FROM admin_users WHERE user_id = ?', [userId]);
        if (userRows.length === 0) {
            return res.status(404).json({ error: 'User not found' });
        }

        // Delete user
        await connection.execute('DELETE FROM admin_users WHERE user_id = ?', [userId]);

        // Log the action (without password)
        const logData = { ...userRows[0] };
        delete logData.password_hash;
        await logAudit(pool, req.user.user_id, 'admin_users', userId, 'DELETE', logData, null, req.ip);

        await connection.commit();
        res.json({ message: 'User deleted successfully' });
    } catch (error) {
        await connection.rollback();
        console.error('Error deleting user:', error);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        connection.release();
    }
});

// Change password (for current user)
router.put('/change-password', authenticateToken, async (req, res) => {
    try {
        const pool = req.app.locals.pool;
        const { currentPassword, newPassword } = req.body;

        if (!currentPassword || !newPassword) {
            return res.status(400).json({ error: 'Current password and new password are required' });
        }

        if (newPassword.length < 6) {
            return res.status(400).json({ error: 'New password must be at least 6 characters long' });
        }

        // Get current user
        const [userRows] = await pool.execute('SELECT * FROM admin_users WHERE user_id = ?', [req.user.user_id]);
        if (userRows.length === 0) {
            return res.status(404).json({ error: 'User not found' });
        }

        // Verify current password
        const validPassword = await bcrypt.compare(currentPassword, userRows[0].password_hash);
        if (!validPassword) {
            return res.status(400).json({ error: 'Current password is incorrect' });
        }

        // Hash new password
        const newPasswordHash = await bcrypt.hash(newPassword, parseInt(process.env.BCRYPT_ROUNDS) || 10);

        // Update password
        await pool.execute('UPDATE admin_users SET password_hash = ?, updated_at = NOW() WHERE user_id = ?', 
                          [newPasswordHash, req.user.user_id]);

        // Log the action
        await logAudit(pool, req.user.user_id, 'admin_users', req.user.user_id, 'UPDATE', null, { action: 'password_change' }, req.ip);

        res.json({ message: 'Password changed successfully' });
    } catch (error) {
        console.error('Error changing password:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// =============================================
// AUDIT LOG
// =============================================

// Get audit log
router.get('/audit-log', authenticateToken, requireRole(['admin', 'editor']), async (req, res) => {
    try {
        const pool = req.app.locals.pool;
        const action = req.query.action;
        const limit = parseInt(req.query.limit) || 100;
        const offset = parseInt(req.query.offset) || 0;

        let query = `
            SELECT al.log_id, al.table_name, al.record_id, al.action, al.timestamp, 
                   al.ip_address, au.username, au.full_name
            FROM audit_log al
            LEFT JOIN admin_users au ON al.user_id = au.user_id
        `;
        let params = [];

        if (action) {
            query += ' WHERE al.action = ?';
            params.push(action);
        }

        query += ' ORDER BY al.timestamp DESC LIMIT ? OFFSET ?';
        params.push(limit, offset);

        const [rows] = await pool.execute(query, params);
        res.json(rows);
    } catch (error) {
        console.error('Error fetching audit log:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Get audit log details
router.get('/audit-log/:id', authenticateToken, requireRole(['admin']), async (req, res) => {
    try {
        const pool = req.app.locals.pool;
        const logId = req.params.id;
        
        const [rows] = await pool.execute(`
            SELECT al.*, au.username, au.full_name
            FROM audit_log al
            LEFT JOIN admin_users au ON al.user_id = au.user_id
            WHERE al.log_id = ?
        `, [logId]);

        if (rows.length === 0) {
            return res.status(404).json({ error: 'Audit log entry not found' });
        }

        res.json(rows[0]);
    } catch (error) {
        console.error('Error fetching audit log details:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// =============================================
// BULK OPERATIONS
// =============================================

// Bulk import foods from JSON
router.post('/bulk-import/foods', authenticateToken, requireRole(['admin', 'editor']), async (req, res) => {
    const pool = req.app.locals.pool;
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const { foods } = req.body; // Array of food objects
        
        if (!Array.isArray(foods) || foods.length === 0) {
            return res.status(400).json({ error: 'Foods array is required' });
        }

        const results = [];
        const errors = [];

        for (let i = 0; i < foods.length; i++) {
            const food = foods[i];
            try {
                const [result] = await connection.execute(`
                    INSERT INTO foods (food_name, common_name, category, serving_size, serving_weight_grams, description)
                    VALUES (?, ?, ?, ?, ?, ?)
                `, [food.food_name, food.common_name, food.category, food.serving_size, food.serving_weight_grams, food.description]);

                results.push({ row: i + 1, food_id: result.insertId, status: 'success' });
                
                // Add aliases if provided
                if (food.aliases && Array.isArray(food.aliases)) {
                    for (const alias of food.aliases) {
                        await connection.execute(
                            'INSERT INTO food_aliases (food_id, alias_name) VALUES (?, ?)',
                            [result.insertId, alias]
                        );
                    }
                }

                // Log each import
                await logAudit(pool, req.user.user_id, 'foods', result.insertId, 'INSERT', null, food, req.ip);
            } catch (error) {
                errors.push({ row: i + 1, error: error.message, food: food.food_name });
            }
        }

        await connection.commit();
        res.json({ 
            message: 'Bulk import completed', 
            successful: results.length, 
            failed: errors.length,
            results, 
            errors 
        });
    } catch (error) {
        await connection.rollback();
        console.error('Error in bulk import:', error);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        connection.release();
    }
});

// =============================================
// SYSTEM MANAGEMENT
// =============================================

// Get system information (admin only)
router.get('/system-info', authenticateToken, requireRole(['admin']), async (req, res) => {
    try {
        const pool = req.app.locals.pool;
        const [dbVersion] = await pool.execute('SELECT VERSION() as version');
        const [dbStats] = await pool.execute('SHOW STATUS LIKE "Threads_connected"');
        
        res.json({
            server: {
                node_version: process.version,
                uptime: process.uptime(),
                memory_usage: process.memoryUsage(),
                environment: process.env.NODE_ENV || 'development'
            },
            database: {
                version: dbVersion[0].version,
                connections: dbStats[0].Value
            },
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        console.error('Error fetching system info:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Clear cache or refresh data
router.post('/cache/clear', authenticateToken, requireRole(['admin']), async (req, res) => {
    try {
        const pool = req.app.locals.pool;
        // Add cache clearing logic here if you implement caching
        await logAudit(pool, req.user.user_id, 'system', 0, 'UPDATE', null, { action: 'cache_clear' }, req.ip);
        res.json({ message: 'Cache cleared successfully' });
    } catch (error) {
        console.error('Error clearing cache:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;