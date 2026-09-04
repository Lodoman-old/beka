import { Router, Request, Response } from 'express';
import { envolver } from '../utils/http';
import { leerTokenDoc, bufferPdfVenta, bufferPdfAbono } from '../services/recibos.service';

const router = Router();

function enviarPdf(req: Request, res: Response): Promise<void> {
  return (async () => {
    const token = req.params.token as string;
    const doc = leerTokenDoc(token);
    const { buffer, nombre } =
      doc.tipo === 'venta' ? await bufferPdfVenta(doc.id) : await bufferPdfAbono(doc.id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${nombre}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  })();
}

router.get('/:token', envolver(enviarPdf));

export default router;
