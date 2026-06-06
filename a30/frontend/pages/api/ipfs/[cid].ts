import type { NextApiRequest, NextApiResponse } from 'next';

const NODE_API = process.env.NODE_API || 'http://localhost:8080';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.status(200).end();
    return;
  }

  res.setHeader('Access-Control-Allow-Origin', '*');

  const { cid } = req.query;

  if (!cid || typeof cid !== 'string') {
    res.status(400).json({ error: 'CID required' });
    return;
  }

  try {
    const nodeResponse = await fetch(`${NODE_API}/api/v1/ipfs/cat/${cid}`);
    if (nodeResponse.ok) {
      const contentType = nodeResponse.headers.get('content-type');
      if (contentType) {
        res.setHeader('Content-Type', contentType);
      }
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      const data = await nodeResponse.arrayBuffer();
      res.status(200).send(Buffer.from(data));
      return;
    }
  } catch (error) {
    console.warn('Node API unavailable for CID:', cid);
  }

  try {
    const gatewayResponse = await fetch(`https://ipfs.io/ipfs/${cid}`);
    if (gatewayResponse.ok) {
      const contentType = gatewayResponse.headers.get('content-type');
      if (contentType) {
        res.setHeader('Content-Type', contentType);
      }
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      const data = await gatewayResponse.arrayBuffer();
      res.status(200).send(Buffer.from(data));
      return;
    }
  } catch (error) {
    console.warn('IPFS gateway unavailable for CID:', cid);
  }

  res.status(502).json({ error: 'Failed to fetch from IPFS' });
}
