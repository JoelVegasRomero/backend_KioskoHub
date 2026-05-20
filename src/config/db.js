const { Pool } = require("pg");
require("dotenv").config();

// Creamos un objeto de configuración vacío
const config = {};

// Si existe DATABASE_URL (Producción en Neon), la usamos directamente
if (process.env.DATABASE_URL) {
  config.connectionString = process.env.DATABASE_URL;
  config.ssl = {
    rejectUnauthorized: false, // Requerido por Neon para conexiones seguras SSL desde fuera
  };
} else {
  // Si no existe, usamos los datos por separado (Desarrollo local con Docker)
  config.host = process.env.DB_HOST || "localhost";
  config.user = process.env.DB_USER || "admin_user";
  config.password = process.env.DB_PASSWORD || "admin_password";
  config.database = process.env.DB_NAME || "tienda_db";
  config.port = parseInt(process.env.DB_PORT || "5432");
}

const pool = new Pool(config);

pool.on("connect", () => {
  console.log("Base de datos conectada con éxito.");
});

pool.on("error", (err) => {
  console.error("Error inesperado en el cliente de base de datos:", err);
  process.exit(-1);
});

module.exports = {
  query: (text, params) => pool.query(text, params),
  pool,
};
