import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import fs from 'fs';
import path from 'path';
import { extraerCatalogoNice, ProgresoScrape } from '../src/scraper/nice.scraper';

const app = express();
const PORT = 4200;
const RUTA_ESTADO = process.env.SCRAPE_ESTADO_FILE || path.join(process.cwd(), 'data', 'scrape-estado.json');

fs.mkdirSync(path.dirname(RUTA_ESTADO), { recursive: true });

function escribirEstado(datos: Record<string, unknown>): void {
  try {
    fs.writeFileSync(RUTA_ESTADO, JSON.stringify({ ...datos, actualizado: new Date().toISOString() }));
  } catch (e) {
    console.error('[scraper] no pude escribir el estado:', (e as Error).message);
  }
}

let scraping = false;

app.get('/health', (_req, res) => {
  res.json({ ok: true, scraping });
});

app.get('/scrape-estado', (_req, res) => {
  if (!fs.existsSync(RUTA_ESTADO)) {
    res.json({ estado: 'nunca' });
    return;
  }
  res.json(JSON.parse(fs.readFileSync(RUTA_ESTADO, 'utf8')));
});

app.post('/scrape', async (_req, res) => {
  if (scraping) {
    res.status(409).json({ error: 'Ya hay una sincronizacion en curso' });
    return;
  }

  scraping = true;
  escribirEstado({ estado: 'iniciando' });
  res.json({ ok: true, mensaje: 'Sincronizacion del catalogo iniciada' });

  try {
    const resultado = await extraerCatalogoNice((progreso: ProgresoScrape) =>
      escribirEstado({ estado: 'ejecutando', ...progreso })
    );
    escribirEstado({
      estado: 'ok',
      resumen: resultado.resumen,
      productos: resultado.productos_extraidos,
      paginas: resultado.paginas_procesadas,
      porcentaje: 100,
    });
    console.log('[scraper] completado:', JSON.stringify(resultado.resumen));
  } catch (e) {
    const msg = (e as Error).message;
    escribirEstado({ estado: 'error', mensaje: msg });
    console.error('[scraper] fallo:', msg);
  } finally {
    scraping = false;
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[scraper] escuchando en puerto ${PORT}`);
});
