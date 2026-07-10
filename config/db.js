const { Pool } = require("pg");

const pool = new Pool({
  user: "postgres",
  host: "localhost",
  database: "knowledge_db",
  password: "admin124",
  port: 5432,
});

module.exports = pool;
