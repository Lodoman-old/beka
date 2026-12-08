import { Request, Response, Router } from 'express';
import { envolver } from '../utils/http';
import { obtenerValor } from '../services/sistema.service';
import * as tupedido from '../services/tupedido.service';

const router = Router();

router.get(
  '/estado',
  envolver(async (_req: Request, res: Response) => {
    res.json(await tupedido.estadoIntegracion());
  })
);

router.post(
  '/publicar-catalogo',
  envolver(async (_req: Request, res: Response) => {
    res.json(await tupedido.publicarCatalogo());
  })
);

router.post(
  '/sincronizar-pedidos',
  envolver(async (_req: Request, res: Response) => {
    res.json(await tupedido.sincronizarPedidos());
  })
);

router.post(
  '/entregar/:ventaId',
  envolver(async (req: Request, res: Response) => {
    const ventaId = Number(req.params.ventaId);
    if (!Number.isInteger(ventaId) || ventaId <= 0) {
      res.status(400).json({ error: 'Id de venta invalido' });
      return;
    }
    res.json(await tupedido.crearEnvio(ventaId, req.body ?? {}));
  })
);

export async function manejarWebhookTuPedido(req: Request, res: Response): Promise<void> {
  const secreto = await obtenerValor('TUPEDIDO_WEBHOOK_SECRET');
  if (secreto && req.header('x-beka-secret') !== secreto) {
    res.status(401).json({ error: 'No autorizado' });
    return;
  }
  const resultado = await tupedido.registrarPedidoExterno(req.body);
  res.status(200).json(resultado);
}

export default router;
