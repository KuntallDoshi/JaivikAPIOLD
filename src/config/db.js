// src/config/db.js
const sql = require('mssql');
const path = require('path');

// 🚀 FIXED FOR PLESK/IISNODE: Use absolute path to guarantee .env is loaded
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const dbConfig = {
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    server: process.env.DB_SERVER,
    database: process.env.DB_NAME,
    options: {
        encrypt: false, // Set to true if you are on Azure
        trustServerCertificate: true // Required for Plesk/Windows
    }
};

const connectDB = async () => {
    try {
        const pool = await sql.connect(dbConfig);
        console.log('✅ MSSQL Database connected successfully');
        return pool;
    } catch (error) {
        console.error('❌ Database connection failed:', error.message);
    }
};

module.exports = {
    sql,
    connectDB
};