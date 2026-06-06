import { Request, Response, NextFunction } from 'express';
import { createHandshake, serializeHandshake, deserializeHandshake, PROTOCOL_MAGIC } from './types';

export function handshakeHandler(req: Request, res: Response): void {
  if (req.method === 'POST' && req.headers['content-type'] === 'application/octet-stream') {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    req.on('end', () => {
      const data = Buffer.concat(chunks);
      const clientHandshake = deserializeHandshake(data);
      if (clientHandshake) {
        const serverHandshake = createHandshake();
        const response = serializeHandshake(serverHandshake);
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('X-Protocol-Magic', PROTOCOL_MAGIC.toString(16));
        res.setHeader('X-Protocol-Version', '1');
        res.send(response);
      } else {
        res.status(400).send('Invalid protocol handshake');
      }
    });
  } else {
    const serverHandshake = createHandshake();
    const response = serializeHandshake(serverHandshake);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-Protocol-Magic', PROTOCOL_MAGIC.toString(16));
    res.setHeader('X-Protocol-Version', '1');
    res.send(response);
  }
}

export function validateHandshake(req: Request, res: Response, next: NextFunction): void {
  const magic = req.headers['x-protocol-magic'];
  if (magic && parseInt(magic as string, 16) === PROTOCOL_MAGIC) {
    next();
  } else if (req.path === '/api/handshake') {
    next();
  } else {
    res.status(426).json({
      error: 'Protocol handshake required',
      handshakeUrl: '/api/handshake',
    });
  }
}
