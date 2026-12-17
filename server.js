// server.js
const express = require('express');
const cors = require('cors');
require('dotenv').config();
const { connectDB } = require('./src/config/db');
const helmet = require('helmet');
const { registerUploadRoutes } = require('./src/routes/uploadRoutes');
const app = express();

// Middleware
app.use(helmet()); // Secure HTTP headers
app.use(cors());

// 🚀 FIXED: Only use the 50mb limit parsers, and put them BEFORE any routes
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
registerUploadRoutes(app);
// Initialize Database Connection
connectDB();

// Basic health check route
app.get('/api/health', (req, res) => {
    res.status(200).json({ status: 'API is running and connected to DB!' });
});

app.use('/api/auth', require('./src/routes/authRoutes'));
app.use('/api/products', require('./src/routes/productRoutes'));
app.use('/api/tickets', require('./src/routes/ticketRoutes'));
app.use('/api/dashboard', require('./src/routes/dashboardRoutes'));
app.use('/api/preload', require('./src/routes/preloadRoutes'));
app.use('/api/users', require('./src/routes/userRoutes'));
app.use('/api/sizes', require('./src/routes/sizeRoutes'));
app.use('/api/franchises', require('./src/routes/franchiseRoutes'));
app.use('/api/admin', require('./src/routes/adminRoutes'));
app.use('/api/parts', require('./src/routes/partRoutes'));
app.use('/api/dealers', require('./src/routes/dealerRoutes'));
app.get('/api/tables', async (req, res) => {
    try {
        const { sql } = require('./src/config/db');
        const result = await sql.query(`
            SELECT TABLE_NAME 
            FROM INFORMATION_SCHEMA.TABLES 
            WHERE TABLE_TYPE = 'BASE TABLE'
        `);
        // Map the result to just return an array of names
        const tableNames = result.recordset.map(t => t.TABLE_NAME);
        res.status(200).json(tableNames);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/columns/products', async (req, res) => {
    try {
        const { sql } = require('./src/config/db');
        const result = await sql.query`
           SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH
            FROM INFORMATION_SCHEMA.COLUMNS 
            WHERE TABLE_NAME = 'tbl_ProductSizeMaster'
        `;
        
        const columns = result.recordset.map(col => col.COLUMN_NAME);
        res.status(200).json(columns);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: error.message });
    }
});

// Start the server
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT}`);
});