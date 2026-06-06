import type { NextApiRequest, NextApiResponse } from 'next';

const NODE_API = process.env.NODE_API || 'http://localhost:8080';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  try {
    const nodeResponse = await fetch(`${NODE_API}/api/v1/status`);
    if (nodeResponse.ok) {
      const data = await nodeResponse.json();
      res.status(200).json(data);
      return;
    }
  } catch (error) {
    console.warn('Node API unavailable');
  }

  res.status(200).json({
    node_id: 'offline',
    addresses: [],
    peer_count: 0,
    ipfs_connected: false,
    dht_mode: 'offline',
  });
}
