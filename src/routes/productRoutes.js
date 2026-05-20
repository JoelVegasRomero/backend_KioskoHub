const express = require('express');
const router = express.Router();
const db = require('../config/db');

// GET all categories
router.get('/categories', async (req, res) => {
  try {
    const result = await db.query('SELECT * FROM categories ORDER BY id ASC');
    res.json(result.rows);
  } catch (error) {
    console.error('Error al obtener categorías:', error);
    res.status(500).json({ error: 'Error del servidor al obtener categorías.' });
  }
});

// GET all products (with search and category slug filter)
router.get('/products', async (req, res) => {
  const { category, search } = req.query;
  try {
    let queryText = `
      SELECT p.*, c.name as category_name, c.slug as category_slug 
      FROM products p 
      LEFT JOIN categories c ON p.category_id = c.id
    `;
    const params = [];
    const conditions = [];

    if (category) {
      params.push(category);
      conditions.push(`c.slug = $${params.length}`);
    }

    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(p.name ILIKE $${params.length} OR p.description ILIKE $${params.length})`);
    }

    if (conditions.length > 0) {
      queryText += ' WHERE ' + conditions.join(' AND ');
    }

    queryText += ' ORDER BY p.id DESC';

    const result = await db.query(queryText, params);
    res.json(result.rows);
  } catch (error) {
    console.error('Error al obtener productos:', error);
    res.status(500).json({ error: 'Error del servidor al obtener productos.' });
  }
});

// GET product by ID
router.get('/products/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const result = await db.query(
      `SELECT p.*, c.name as category_name, c.slug as category_slug 
       FROM products p 
       LEFT JOIN categories c ON p.category_id = c.id 
       WHERE p.id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Producto no encontrado.' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error al obtener producto:', error);
    res.status(500).json({ error: 'Error del servidor al obtener el producto.' });
  }
});

// POST a new product (Admin)
router.post('/products', async (req, res) => {
  const { name, description, price, stock, category_id, image_url } = req.body;

  if (!name || price === undefined || stock === undefined || !category_id) {
    return res.status(400).json({ error: 'Por favor, proporciona nombre, precio, stock y categoría.' });
  }

  try {
    const result = await db.query(
      `INSERT INTO products (name, description, price, stock, category_id, image_url) 
       VALUES ($1, $2, $3, $4, $5, $6) 
       RETURNING *`,
      [name, description, price, stock, category_id, image_url || '/assets/default.jpg']
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error al crear producto:', error);
    res.status(500).json({ error: 'Error del servidor al crear producto.' });
  }
});

// PUT (update) an existing product (Admin)
router.put('/products/:id', async (req, res) => {
  const { id } = req.params;
  const { name, description, price, stock, category_id, image_url } = req.body;

  if (!name || price === undefined || stock === undefined || !category_id) {
    return res.status(400).json({ error: 'Por favor, proporciona nombre, precio, stock y categoría.' });
  }

  try {
    const result = await db.query(
      `UPDATE products 
       SET name = $1, description = $2, price = $3, stock = $4, category_id = $5, image_url = $6 
       WHERE id = $7 
       RETURNING *`,
      [name, description, price, stock, category_id, image_url, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Producto no encontrado para actualizar.' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error al actualizar producto:', error);
    res.status(500).json({ error: 'Error del servidor al actualizar producto.' });
  }
});

// DELETE a product (Admin)
router.delete('/products/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const result = await db.query('DELETE FROM products WHERE id = $1 RETURNING *', [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Producto no encontrado para eliminar.' });
    }

    res.json({ message: 'Producto eliminado con éxito.', product: result.rows[0] });
  } catch (error) {
    console.error('Error al eliminar producto:', error);
    res.status(500).json({ error: 'Error del servidor al eliminar producto.' });
  }
});

module.exports = router;
