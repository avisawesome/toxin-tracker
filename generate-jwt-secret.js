// generate-jwt-secret.js
// Run this file to generate a secure JWT secret

const crypto = require('crypto');

console.log('🔐 JWT Secret Generator\n');

// Method 1: Generate using Node.js crypto (Recommended)
const jwtSecret = crypto.randomBytes(64).toString('hex');
console.log('Generated JWT Secret:');
console.log(jwtSecret);
console.log('\nLength:', jwtSecret.length, 'characters');

// Method 2: Generate Base64 encoded
const jwtSecretBase64 = crypto.randomBytes(64).toString('base64');
console.log('\nAlternative (Base64):');
console.log(jwtSecretBase64);

// Method 3: Generate with timestamp for uniqueness
const timestampedSecret = crypto.randomBytes(32).toString('hex') + Date.now().toString(36);
console.log('\nWith timestamp:');
console.log(timestampedSecret);

console.log('\n📝 Instructions:');
console.log('1. Copy one of the secrets above');
console.log('2. Add it to your .env file as: JWT_SECRET=your_secret_here');
console.log('3. Make sure your .env file is in .gitignore');
console.log('4. Restart your server after updating .env');

console.log('\n⚠️  Security Notes:');
console.log('- Keep this secret private and secure');
console.log('- Never commit it to version control');
console.log('- Use different secrets for different environments');
console.log('- Consider rotating secrets periodically in production');

// Validate existing JWT secret (if provided as argument)
const existingSecret = process.argv[2];
if (existingSecret) {
    console.log('\n🔍 Validating provided secret...');
    if (existingSecret.length < 32) {
        console.log('❌ Secret too short! Should be at least 32 characters');
    } else {
        console.log('✅ Secret length is adequate');
    }
    
    // Check for common weak patterns
    if (existingSecret === 'your-secret-key' || existingSecret.includes('password')) {
        console.log('❌ Secret appears to be a placeholder or contains weak patterns');
    } else {
        console.log('✅ Secret doesn\'t contain obvious weak patterns');
    }
}

// =============================================
// ALTERNATIVE METHODS
// =============================================

console.log('\n🛠️  Alternative Generation Methods:');

console.log('\n1. Command Line (Linux/Mac):');
console.log('   openssl rand -hex 64');
console.log('   openssl rand -base64 64');

console.log('\n2. Node.js One-liner:');
console.log('   node -e "console.log(require(\'crypto\').randomBytes(64).toString(\'hex\'))"');

console.log('\n3. Online (use with caution):');
console.log('   - Only for development, never for production');
console.log('   - Consider sites like RandomKeygen.com');

console.log('\n4. Python:');
console.log('   python -c "import secrets; print(secrets.token_hex(64))"');

// Save to file option
const fs = require('fs');
const readline = require('readline');

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

console.log('\n💾 Save Configuration?');
rl.question('Would you like to create/update a .env file? (y/n): ', (answer) => {
    if (answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes') {
        
        const envContent = `# Toxin Tracker Environment Variables
# Database Configuration
DB_HOST=localhost
DB_USER=root
DB_PASSWORD=your_mysql_password_here
DB_NAME=toxin_tracker
DB_CONNECTION_LIMIT=10

# Server Configuration
PORT=3000
NODE_ENV=development

# Security (IMPORTANT: Keep this secret!)
JWT_SECRET=${jwtSecret}
JWT_EXPIRY=8h
BCRYPT_ROUNDS=10

# Rate Limiting
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX_REQUESTS=100

# CORS
CORS_ORIGIN=*

# Default Admin (Change these!)
DEFAULT_ADMIN_USERNAME=admin
DEFAULT_ADMIN_PASSWORD=admin123
DEFAULT_ADMIN_EMAIL=admin@toxintracker.com

# Optional: Production Settings
# NODE_ENV=production
# CORS_ORIGIN=https://yourdomain.com
# DB_HOST=your-production-db-host
`;

        try {
            // Check if .env already exists
            if (fs.existsSync('.env')) {
                console.log('\n⚠️  .env file already exists!');
                rl.question('Overwrite existing .env file? (y/n): ', (overwrite) => {
                    if (overwrite.toLowerCase() === 'y' || overwrite.toLowerCase() === 'yes') {
                        fs.writeFileSync('.env', envContent);
                        console.log('✅ .env file updated successfully!');
                    } else {
                        console.log('ℹ️  .env file left unchanged. Copy the JWT secret manually.');
                    }
                    rl.close();
                });
            } else {
                fs.writeFileSync('.env', envContent);
                console.log('✅ .env file created successfully!');
                console.log('📝 Please update the database password and other settings as needed.');
                rl.close();
            }
        } catch (error) {
            console.log('❌ Error creating .env file:', error.message);
            rl.close();
        }
    } else {
        console.log('ℹ️  Copy the JWT secret to your .env file manually.');
        rl.close();
    }
});

// Export for use in other files
module.exports = {
    generateSecret: () => crypto.randomBytes(64).toString('hex'),
    validateSecret: (secret) => {
        if (!secret) return { valid: false, message: 'Secret is required' };
        if (secret.length < 32) return { valid: false, message: 'Secret too short (minimum 32 characters)' };
        if (secret === 'your-secret-key') return { valid: false, message: 'Using default/placeholder secret' };
        return { valid: true, message: 'Secret is valid' };
    }
};