const express = require('express');
const cors = require('cors');
require('dotenv').config();

const db = require('./config/db');
const productRoutes = require('./routes/productRoutes');
const orderRoutes = require('./routes/orderRoutes');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// Routes
app.use('/api', productRoutes);
app.use('/api', orderRoutes);

// Auth Route
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body;
  const expectedUsername = process.env.ADMIN_USERNAME || 'vecina';
  const expectedPassword = process.env.ADMIN_PASSWORD || 'vecina123';

  if (username === expectedUsername && password === expectedPassword) {
    return res.json({ 
      success: true, 
      token: 'session_token_vecina_secret_key_12345',
      message: 'Inicio de sesión correcto.'
    });
  } else {
    return res.status(401).json({ 
      success: false, 
      error: 'Usuario o contraseña incorrectos.' 
    });
  }
});

// Health Check
app.get('/api/health', async (req, res) => {
  try {
    const dbCheck = await db.query('SELECT NOW()');
    res.json({
      status: 'OK',
      message: 'El servidor Express está en funcionamiento.',
      db_time: dbCheck.rows[0].now
    });
  } catch (error) {
    console.error('Error en chequeo de salud (health check):', error);
    res.status(500).json({
      status: 'ERROR',
      message: 'Servidor activo pero con error de conexión a la base de datos.',
      error: error.message
    });
  }
});

// Root check
app.get('/', (req, res) => {
  res.send('API de Tienda Multiservicios activa. Usa los endpoints de /api/...');
});

// Start Server
app.listen(PORT, () => {
  console.log(`Servidor Express corriendo en http://localhost:${PORT}`);
});
