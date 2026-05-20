const express = require('express');
const router = express.Router();
const db = require('../config/db');
const fs = require('fs');
const path = require('path');

// Helper to generate a beautiful ASCII ticket
const generateTicketText = (order, itemsDetails) => {
  const dateStr = new Date(order.created_at).toLocaleString('es-ES');
  let text = `========================================\n`;
  text += `        EL RINCÓN DE LA VECINA\n`;
  text += `        Tu Tienda de Confianza\n`;
  text += `========================================\n`;
  text += `Ticket de Compra: #${order.id}\n`;
  text += `Fecha: ${dateStr}\n`;
  text += `Cliente: ${order.customer_name}\n`;
  text += `Email: ${order.customer_email}\n`;
  if (order.customer_phone) {
    text += `Teléfono: ${order.customer_phone}\n`;
  }
  text += `----------------------------------------\n`;
  text += `Cant  Producto            Precio   Total\n`;
  text += `----------------------------------------\n`;
  
  itemsDetails.forEach(item => {
    const itemPrice = parseFloat(item.price).toFixed(2);
    const itemTotal = (parseFloat(item.price) * item.quantity).toFixed(2);
    // Pad name to 18 characters
    const nameToUse = item.product_name || 'Producto';
    const paddedName = nameToUse.substring(0, 18).padEnd(18, ' ');
    const paddedQty = String(item.quantity).padStart(3, ' ');
    const paddedPrice = String(itemPrice).padStart(7, ' ');
    const paddedTotal = String(itemTotal).padStart(7, ' ');
    text += `${paddedQty}  ${paddedName} ${paddedPrice}€ ${paddedTotal}€\n`;
  });
  
  text += `----------------------------------------\n`;
  text += `TOTAL:                     ${parseFloat(order.total).toFixed(2)}€\n`;
  text += `========================================\n`;
  text += `¡Gracias por tu compra en el barrio!\n`;
  text += `Cualquier duda, consúltale a la vecina.\n`;
  text += `========================================\n`;
  return text;
};

// POST - Place a new order
router.post('/orders', async (req, res) => {
  const { customer_name, customer_email, customer_phone, items } = req.body;

  if (!customer_name || !customer_email || !items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Por favor, proporciona los datos del cliente y al menos un artículo.' });
  }

  // Get database connection client from pool to run a transaction
  const client = await db.pool.connect();

  try {
    await client.query('BEGIN');

    let orderTotal = 0;
    const orderItemsToInsert = [];

    // Verify stock and calculate total price for each item
    for (const item of items) {
      const { product_id, quantity } = item;

      if (!product_id || !quantity || quantity <= 0) {
        throw new Error('Datos de artículo inválidos.');
      }

      // Lock row for writing to prevent race conditions during checkout
      const productRes = await client.query(
        'SELECT id, name, price, stock FROM products WHERE id = $1 FOR UPDATE',
        [product_id]
      );

      if (productRes.rows.length === 0) {
        throw new Error(`El producto con ID ${product_id} no existe.`);
      }

      const product = productRes.rows[0];

      // Check stock
      if (product.stock < quantity) {
        throw new Error(`Stock insuficiente para "${product.name}". Stock disponible: ${product.stock}, Solicitado: ${quantity}`);
      }

      const itemTotal = parseFloat(product.price) * quantity;
      orderTotal += itemTotal;

      orderItemsToInsert.push({
        product_id: product.id,
        product_name: product.name,
        quantity,
        price: product.price
      });

      // Deduct stock
      await client.query(
        'UPDATE products SET stock = stock - $1 WHERE id = $2',
        [quantity, product.id]
      );
    }

    // Insert Order
    const orderRes = await client.query(
      `INSERT INTO orders (customer_name, customer_email, customer_phone, total, status) 
       VALUES ($1, $2, $3, $4, 'pendiente') 
       RETURNING *`,
      [customer_name, customer_email, customer_phone || null, orderTotal]
    );

    const orderId = orderRes.rows[0].id;

    // Insert Order Items
    for (const orderItem of orderItemsToInsert) {
      await client.query(
        `INSERT INTO order_items (order_id, product_id, quantity, price) 
         VALUES ($1, $2, $3, $4)`,
        [orderId, orderItem.product_id, orderItem.quantity, orderItem.price]
      );
    }

    await client.query('COMMIT');
    
    // Generate ticket text and save it locally
    const orderObj = orderRes.rows[0];
    const ticketText = generateTicketText(orderObj, orderItemsToInsert);
    
    try {
      const ticketsDir = path.join(__dirname, '../../tickets');
      if (!fs.existsSync(ticketsDir)) {
        fs.mkdirSync(ticketsDir, { recursive: true });
      }
      const ticketPath = path.join(ticketsDir, `ticket_${orderId}.txt`);
      fs.writeFileSync(ticketPath, ticketText, 'utf8');
      console.log(`[Ticket] Pedido #${orderId} guardado con éxito en: ${ticketPath}`);
    } catch (fsErr) {
      console.error('Error al guardar el archivo del ticket en disco:', fsErr);
    }

    res.status(201).json({ 
      message: 'Pedido creado con éxito.', 
      order: orderObj,
      ticket: ticketText 
    });

  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error al realizar pedido:', error.message);
    res.status(400).json({ error: error.message || 'Error al procesar el pedido.' });
  } finally {
    client.release();
  }
});

// GET - List all orders (Admin) with detailed items
router.get('/orders', async (req, res) => {
  try {
    // Get all orders
    const ordersRes = await db.query('SELECT * FROM orders ORDER BY id DESC');
    const orders = ordersRes.rows;

    // Get all order items grouped or we can just fetch all and map them
    const itemsRes = await db.query(
      `SELECT oi.*, p.name as product_name, p.image_url 
       FROM order_items oi 
       LEFT JOIN products p ON oi.product_id = p.id`
    );
    const allItems = itemsRes.rows;

    // Attach items to their respective orders
    const ordersWithItems = orders.map(order => {
      return {
        ...order,
        items: allItems.filter(item => item.order_id === order.id)
      };
    });

    res.json(ordersWithItems);
  } catch (error) {
    console.error('Error al obtener pedidos:', error);
    res.status(500).json({ error: 'Error del servidor al obtener pedidos.' });
  }
});

// PUT - Update order status (Admin)
router.put('/orders/:id/status', async (req, res) => {
  const { id } = req.params;
  const { status } = req.body; // 'pendiente', 'completado', 'cancelado'

  if (!['pendiente', 'completado', 'cancelado'].includes(status)) {
    return res.status(400).json({ error: 'Estado de pedido no válido.' });
  }

  const client = await db.pool.connect();

  try {
    await client.query('BEGIN');

    // Get current order status
    const currentOrderRes = await client.query('SELECT status FROM orders WHERE id = $1 FOR UPDATE', [id]);
    if (currentOrderRes.rows.length === 0) {
      throw new Error('Pedido no encontrado.');
    }

    const currentStatus = currentOrderRes.rows[0].status;

    // If changing to 'cancelado' from something else, restore stock
    if (status === 'cancelado' && currentStatus !== 'cancelado') {
      const itemsRes = await client.query('SELECT product_id, quantity FROM order_items WHERE order_id = $1', [id]);
      for (const item of itemsRes.rows) {
        if (item.product_id) {
          await client.query(
            'UPDATE products SET stock = stock + $1 WHERE id = $2',
            [item.quantity, item.product_id]
          );
        }
      }
    }
    // If changing FROM 'cancelado' to another status, deduct stock again (checking availability)
    else if (currentStatus === 'cancelado' && status !== 'cancelado') {
      const itemsRes = await client.query('SELECT product_id, quantity FROM order_items WHERE order_id = $1', [id]);
      for (const item of itemsRes.rows) {
        if (item.product_id) {
          const productRes = await client.query('SELECT name, stock FROM products WHERE id = $1 FOR UPDATE', [item.product_id]);
          const product = productRes.rows[0];
          if (product.stock < item.quantity) {
            throw new Error(`Stock insuficiente para reactivar el pedido. "${product.name}" solo tiene ${product.stock} unidades disponibles.`);
          }
          await client.query(
            'UPDATE products SET stock = stock - $1 WHERE id = $2',
            [item.quantity, item.product_id]
          );
        }
      }
    }

    // Update order status
    const result = await client.query(
      'UPDATE orders SET status = $1 WHERE id = $2 RETURNING *',
      [status, id]
    );

    await client.query('COMMIT');
    res.json({ message: 'Estado del pedido actualizado.', order: result.rows[0] });

  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error al actualizar estado de pedido:', error.message);
    res.status(400).json({ error: error.message || 'Error al actualizar pedido.' });
  } finally {
    client.release();
  }
});

module.exports = router;
