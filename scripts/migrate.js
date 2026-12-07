const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  }
});

const runMigrations = async () => {
  try {
    console.log('🚀 Iniciando migraciones...');

    // Leer archivo de migraciones
    const migrationFile = path.join(__dirname, '../migrations/002_phase6_social.sql');
    const sql = fs.readFileSync(migrationFile, 'utf8');

    // Separar por ; y ejecutar cada statement
    const statements = sql.split(';').filter(s => s.trim().length > 0);

    for (let i = 0; i < statements.length; i++) {
      const statement = statements[i].trim();
      if (statement) {
        console.log(`⏳ Ejecutando statement ${i + 1}/${statements.length}...`);
        await pool.query(statement);
        console.log(`✓ Statement ${i + 1} completado`);
      }
    }

    console.log('✅ Migraciones completadas exitosamente');
    console.log('📊 Tablas creadas:');
    console.log('  - profiles');
    console.log('  - posts');
    console.log('  - comments');
    console.log('  - likes');
    console.log('  - follows');
    console.log('📈 Índices creados para performance');

    process.exit(0);
  } catch (error) {
    console.error('❌ Error en migraciones:', error.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
};

runMigrations();
