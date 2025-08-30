// config/server.js
// Server configuration

require('dotenv').config();

const config = {
    port: parseInt(process.env.PORT) || 3000,
    nodeEnv: process.env.NODE_ENV || 'development',
    
    // Security settings
    bcryptRounds: parseInt(process.env.BCRYPT_ROUNDS) || 10,
    
    // Rate limiting
    rateLimit: {
        windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000, // 15 minutes
        max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100 // requests per window
    },
    
    // CORS settings
    cors: {
        origin: process.env.CORS_ORIGIN || '*',
        credentials: true
    },
    
    // Default admin user
    defaultAdmin: {
        username: process.env.DEFAULT_ADMIN_USERNAME || 'admin',
        password: process.env.DEFAULT_ADMIN_PASSWORD || 'admin123',
        email: process.env.DEFAULT_ADMIN_EMAIL || 'admin@toxintracker.com',
        fullName: 'System Administrator'
    }
};

// Validation
function validateConfig() {
    const required = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'JWT_SECRET'];
    const missing = required.filter(key => !process.env[key]);
    
    if (missing.length > 0) {
        console.error('❌ Missing required environment variables:', missing.join(', '));
        return false;
    }
    
    return true;
}

module.exports = {
    config,
    validateConfig
};
