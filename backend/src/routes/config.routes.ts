import { Router, Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import * as sistema from '../services/sistema.service';
import { subirLogo } from '../services/imagenes.service';
import { estadoWhatsApp, reiniciarWhatsApp } from '../services/whatsapp.service';
import { envolver, stringObligatorio } from '../utils/http';
import { env } from '../config/env';

const SCRAPPER_URL = process.env.SCRAPPER_URL || 'http://localhost:4200';

const router = Router();

export async function manejarQrWhatsApp(_req: Request, res: Response): Promise<void> {
  const rutaQr = path.join(sistema.DIR_DATOS, 'qr.png');
  if (!fs.existsSync(rutaQr)) {
    res.status(404).json({ error: 'QR_NO_DISPONIBLE' });
    return;
  }
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(rutaQr);
}

router.get('/whatsapp-qr', envolver(manejarQrWhatsApp));

export async function manejarLogoGet(_req: Request, res: Response): Promise<void> {
  if (!sistema.existeLogo()) {
    res.status(404).json({ error: 'LOGO_NO_EXISTE' });
    return;
  }
  const ruta = sistema.RUTA_LOGO;
  const tipo = ruta.endsWith('.png') ? 'image/png' : 'image/jpeg';
  res.setHeader('Content-Type', tipo);
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(ruta);
}

export async function manejarLogoUrl(_req: Request, res: Response): Promise<void> {
  const url = await sistema.obtenerValor('LOGO_URL');
  res.json({ url: url || null });
}

router.put(
  '/logo',
  envolver(async (req, res) => {
    const imagen = stringObligatorio(req.body?.imagen, 'imagen');
    sistema.guardarLogo(imagen);
    try {
      const urlCloud = await subirLogo(imagen);
      if (urlCloud) await sistema.guardarValor('LOGO_URL', urlCloud);
    } catch (e) {
      console.error('[config] no pude subir el logo a Cloudinary:', (e as Error).message);
    }
    res.json({ ok: true });
  })
);

router.delete(
  '/logo',
  envolver(async (_req, res) => {
    sistema.eliminarLogo();
    await sistema.guardarValor('LOGO_URL', '');
    res.json({ ok: true });
  })
);

router.get(
  '/logo-url',
  envolver(manejarLogoUrl)
);

router.get(
  '/',
  envolver(async (_req, res) => {
    const configuracion = await sistema.obtenerConfiguracion();
    res.json(configuracion);
  })
);

router.put(
  '/',
  envolver(async (req, res) => {
    const clave = stringObligatorio(req.body?.clave, 'clave');
    const valor = stringObligatorio(req.body?.valor, 'valor');
    await sistema.guardarValor(clave, valor);
    res.json({ ok: true });
  })
);

router.get(
  '/whatsapp',
  envolver(async (_req, res) => {
    res.json(estadoWhatsApp());
  })
);

router.post(
  '/whatsapp/reiniciar',
  envolver(async (_req, res) => {
    reiniciarWhatsApp();
    res.json(estadoWhatsApp());
  })
);

router.get(
  '/scrape-estado',
  envolver(async (_req, res) => {
    try {
      const resp = await fetch(`${SCRAPPER_URL}/scrape-estado`);
      const datos = await resp.json();
      res.json(datos);
    } catch {
      res.json({ estado: 'nunca' });
    }
  })
);

router.post(
  '/scrape',
  envolver(async (_req, res) => {
    let resp;
    try {
      resp = await fetch(`${SCRAPPER_URL}/scrape`, { method: 'POST' });
    } catch {
      throw new Error('No se pudo conectar con el servicio de scraping; esta offline?');
    }
    const datos = await resp.json();
    if (!resp.ok) {
      res.status(resp.status).json(datos);
      return;
    }
    res.json(datos);
  })
);

router.get(
  '/ambiente',
  envolver(async (_req, res) => {
    res.json({
      PORT: env.PORT,
      NOMBRE_NEGOCIO: env.NOMBRE_NEGOCIO,
      MARGEN_GANANCIA: env.MARGEN_GANANCIA_DEFAULT,
      WHATSAPP_ENABLED: env.WHATSAPP_ENABLED,
      NICE_URL_LOGIN: env.NICE_URL_LOGIN,
      NICE_USER: env.NICE_USER,
    });
  })
);

export default router;