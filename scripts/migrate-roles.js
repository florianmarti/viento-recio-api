#!/usr/bin/env node

const { pool } = require('../lib/db');
const fs = require('fs');
const path = require('path');

async function runMigration() {
  console.log('🚀 Ejecutando migración de roles dinámicos...');

  try {
    // Leer archivo schema-roles.sql
    const schemaPath = path.join(__dirname, '../schema-roles.sql');
    const schema = fs.readFileSync(schemaPath, 'utf8');

    // Ejecutar
    await pool.query(schema);

    console.log('✅ Migración completada exitosamente');
    process.exit(0);
  } catch (err) {
    console.error('❌ Error en migración:', err.message);
    process.exit(1);
  }
}

runMigration();
