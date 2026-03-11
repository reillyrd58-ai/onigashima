const { Pool } = require('pg');

const pool = new Pool({
  // Configuration variables here
});

const initializeDatabase = async () => {
  try {
    // Create users table
    await pool.query(`CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255) UNIQUE NOT NULL,
      password VARCHAR(255) NOT NULL
    );`);

    // Create devices table
    await pool.query(`CREATE TABLE IF NOT EXISTS devices (
      id SERIAL PRIMARY KEY,
      user_id INT REFERENCES users(id),
      name VARCHAR(255) NOT NULL,
      pairing_code VARCHAR(255) UNIQUE NOT NULL
    );`);

    // Create messages table
    await pool.query(`CREATE TABLE IF NOT EXISTS messages (
      id SERIAL PRIMARY KEY,
      device_id INT REFERENCES devices(id),
      content TEXT NOT NULL,
      sent_at TIMESTAMP NOT NULL DEFAULT NOW()
    );`);

    // Add more tables: backups, versions, support_messages

    console.log('Database initialized');
  } catch (error) {
    console.error('Error initializing database:', error);
  }
};

module.exports = {
  query: (text, params) => pool.query(text, params),
  initializeDatabase
};