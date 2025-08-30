// config/queries.js
// Common database queries

const queries = {
    // Food queries
    getAllFoods: `
        SELECT food_id, food_name, common_name, category, serving_size, 
               serving_weight_grams, description, is_active, created_at, updated_at
        FROM foods 
        ORDER BY food_name ASC
    `,
    
    insertFood: `
        INSERT INTO foods (food_name, common_name, category, serving_size, serving_weight_grams, description)
        VALUES (?, ?, ?, ?, ?, ?)
    `,
    
    // Toxin queries
    getAllToxins: `
        SELECT toxin_id, toxin_name, chemical_name, unit_of_measurement, 
               daily_safe_limit, description, health_effects, is_active, created_at
        FROM toxins 
        ORDER BY toxin_name ASC
    `,
    
    insertToxin: `
        INSERT INTO toxins (toxin_name, chemical_name, unit_of_measurement, daily_safe_limit, description, health_effects, sources)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
    
    // Food-Toxin data queries
    getAllFoodToxins: `
        SELECT ft.food_toxin_id, f.food_name, t.toxin_name, t.unit_of_measurement,
               ft.amount, ft.percent_daily_value, ft.safety_level, ft.data_source,
               ft.confidence_level, ft.last_tested_date, ft.created_at
        FROM food_toxins ft
        JOIN foods f ON ft.food_id = f.food_id
        JOIN toxins t ON ft.toxin_id = t.toxin_id
        ORDER BY f.food_name, t.toxin_name
    `,
    
    insertFoodToxin: `
        INSERT INTO food_toxins (food_id, toxin_id, amount, percent_daily_value, safety_level, 
                               data_source, confidence_level, last_tested_date)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    
    // User queries
    getAllUsers: `
        SELECT user_id, username, email, full_name, role, is_active, created_at, last_login
        FROM admin_users 
        ORDER BY username ASC
    `,
    
    getUserByUsername: `
        SELECT * FROM admin_users WHERE username = ? AND is_active = TRUE
    `,
    
    insertUser: `
        INSERT INTO admin_users (username, email, full_name, role, password_hash)
        VALUES (?, ?, ?, ?, ?)
    `,
    
    // Stats queries
    getDashboardStats: `
        SELECT 
            (SELECT COUNT(*) FROM foods WHERE is_active = TRUE) as totalFoods,
            (SELECT COUNT(*) FROM toxins WHERE is_active = TRUE) as totalToxins,
            (SELECT COUNT(*) FROM food_toxins WHERE safety_level = 'high') as highRiskFoods,
            (SELECT COUNT(*) FROM audit_log WHERE timestamp >= DATE_SUB(NOW(), INTERVAL 7 DAY)) as recentUpdates
    `,
    
    // Audit queries
    getAuditLog: `
        SELECT al.log_id, al.table_name, al.record_id, al.action, al.timestamp, 
               al.ip_address, au.username
        FROM audit_log al
        LEFT JOIN admin_users au ON al.user_id = au.user_id
        ORDER BY al.timestamp DESC LIMIT ?
    `,
    
    insertAuditLog: `
        INSERT INTO audit_log (user_id, table_name, record_id, action, old_values, new_values, ip_address)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `
};

module.exports = queries;