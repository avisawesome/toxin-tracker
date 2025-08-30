// routes/public.js
// Public API routes for the main web application
const express = require('express');
const router = express.Router();

// Get toxin data for a specific food
router.get('/food-toxins/:foodName', async (req, res) => {
    try {
        const pool = req.app.locals.pool;
        const foodName = req.params.foodName;
        
        const [rows] = await pool.execute('CALL GetFoodToxins(?)', [foodName]);
        
        if (!rows[0] || rows[0].length === 0 || !rows[0][0].food_name) {
            return res.status(404).json({ error: 'Food not found' });
        }

        const result = {
            food_name: rows[0][0].food_name,
            serving_size: rows[0][0].serving_size,
            toxins: rows[0].map(row => ({
                toxin_name: row.toxin_name,
                amount: row.amount,
                percent: row.percent,
                level: row.level
            }))
        };

        res.json(result);
    } catch (error) {
        console.error('Error fetching food toxins:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Search foods (for autocomplete)
router.get('/search-foods', async (req, res) => {
    try {
        const pool = req.app.locals.pool;
        const query = req.query.q;
        
        if (!query || query.length < 2) {
            return res.json([]);
        }

        const [rows] = await pool.execute('CALL SearchFoods(?)', [query]);
        res.json(rows[0] || []);
    } catch (error) {
        console.error('Error searching foods:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Get popular/featured foods
router.get('/popular-foods', async (req, res) => {
    try {
        const pool = req.app.locals.pool;
        
        const [rows] = await pool.execute(`
            SELECT f.food_name, f.common_name, f.category 
            FROM foods f 
            WHERE f.is_active = TRUE 
            ORDER BY f.created_at DESC 
            LIMIT 10
        `);
        
        res.json(rows);
    } catch (error) {
        console.error('Error fetching popular foods:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;