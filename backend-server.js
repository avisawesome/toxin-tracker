// server.js
// Main Express server setup and configuration
const express = require('express');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const path = require('path');
require('dotenv').config();

// Import routes
const publicRoutes = require('./routes/public');
const adminRoutes = require('./routes/admin');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET;

// Validate JWT secret
if (!JWT_SECRET || JWT_SECRET.length < 32) {
    console.error('❌ JWT_SECRET must be at least 32 characters long!');
    console.error('💡 Generate one using: node generate-jwt-secret.js');
    process.exit(1);
}

// Security and performance middleware
app.use(helmet({
    contentSecurityPolicy: false // Allow inline styles/scripts for demo
}));
app.use(compression());
app.use(cors({
    origin: process.env.CORS_ORIGIN || '*',
    credentials: true
}));

// Rate limiting
const limiter = rateLimit({
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
    max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100,
    message: 'Too many requests from this IP, please try again later.',
    standardHeaders: true,
    legacyHeaders: false
});

app.use('/api/', limiter);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Database configuration
const dbConfig = {
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'toxin_tracker',
    connectionLimit: parseInt(process.env.DB_CONNECTION_LIMIT) || 10,
    acquireTimeout: 60000,
    timeout: 60000,
    reconnect: true,
    multipleStatements: true
};

// Create connection pool
const pool = mysql.createPool(dbConfig);

// Test database connection
async function testConnection() {
    try {
        const connection = await pool.getConnection();
        console.log('✅ Connected to MySQL database');
        connection.release();
        return true;
    } catch (error) {
        console.error('❌ Database connection failed:', error.message);
        return false;
    }
}

// Make pool available to routes
app.locals.pool = pool;
app.locals.JWT_SECRET = JWT_SECRET;

// Routes
app.use('/api', publicRoutes);
app.use('/api/admin', adminRoutes);

// Static file serving
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

// Health check
app.get('/api/health', async (req, res) => {
    try {
        await pool.execute('SELECT 1 as health_check');
        res.json({ 
            status: 'healthy', 
            timestamp: new Date().toISOString(),
            database: 'connected',
            version: '1.0.0'
        });
    } catch (error) {
        console.error('Health check failed:', error);
        res.status(500).json({ 
            status: 'unhealthy', 
            error: error.message,
            timestamp: new Date().toISOString() 
        });
    }
});

// Error handling middleware
app.use('/api/*', (req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
});

app.use('*', (req, res) => {
    res.status(404).json({ error: 'Route not found' });
});

app.use((error, req, res, next) => {
    console.error('Unhandled error:', error);
    const isDev = process.env.NODE_ENV !== 'production';
    res.status(500).json({ 
        error: 'Internal server error',
        ...(isDev && { details: error.message })
    });
});

// Create default admin user
async function createDefaultAdmin() {
    try {
        const [rows] = await pool.execute('SELECT COUNT(*) as count FROM admin_users WHERE role = "admin"');
        
        if (rows[0].count === 0) {
            console.log('🔧 Creating default admin user...');
            
            const defaultPassword = process.env.DEFAULT_ADMIN_PASSWORD || 'admin123';
            const password_hash = await bcrypt.hash(defaultPassword, 10);
            
            await pool.execute(`
                INSERT INTO admin_users (username, email, full_name, role, password_hash)
                VALUES (?, ?, ?, ?, ?)
            `, [
                process.env.DEFAULT_ADMIN_USERNAME || 'admin',
                process.env.DEFAULT_ADMIN_EMAIL || 'admin@toxintracker.com',
                'System Administrator',
                'admin',
                password_hash
            ]);
            
            console.log('✅ Default admin user created');
            console.log(`   Username: ${process.env.DEFAULT_ADMIN_USERNAME || 'admin'}`);
            console.log(`   Password: ${defaultPassword}`);
            console.log('   ⚠️  Please change the password after first login!');
        }
    } catch (error) {
        console.error('Error creating default admin:', error);
    }
}

// Server startup
async function startServer() {
    try {
        console.log('🚀 Starting Toxin Tracker Server...');
        
        const dbConnected = await testConnection();
        if (!dbConnected) {
            throw new Error('Database connection failed');
        }
        
        await createDefaultAdmin();
        
        const server = app.listen(PORT, () => {
            console.log(`\n🎉 Toxin Tracker server is running!`);
            console.log(`📱 Web App: http://localhost:${PORT}`);
            console.log(`🔐 Admin Panel: http://localhost:${PORT}/admin`);
            console.log(`🔍 Health Check: http://localhost:${PORT}/api/health`);
            console.log(`\n📊 Environment: ${process.env.NODE_ENV || 'development'}`);
        });

        const gracefulShutdown = async (signal) => {
            console.log(`\n🛑 Received ${signal}, shutting down gracefully...`);
            server.close(() => console.log('📤 HTTP server closed'));
            try {
                await pool.end();
                console.log('🗄️  Database connections closed');
            } catch (error) {
                console.error('Error closing database:', error);
            }
            process.exit(0);
        };

        process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
        process.on('SIGINT', () => gracefulShutdown('SIGINT'));
        
    } catch (error) {
        console.error('❌ Failed to start server:', error.message);
        process.exit(1);
    }
}

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
    console.error('💥 Uncaught Exception:', error);
    process.exit(1);
});

process.on('unhandledRejection', (reason) => {
    console.error('💥 Unhandled Rejection:', reason);
    process.exit(1);
});

// Start server
if (require.main === module) {
    startServer();
}

module.exports = { app, pool, testConnection };