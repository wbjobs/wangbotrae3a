import { PaperMetadata, Review, ReviewComments } from '../types';

const NODE_API = process.env.NEXT_PUBLIC_NODE_API || 'http://localhost:8080';
const IPFS_GATEWAY = process.env.NEXT_PUBLIC_IPFS_GATEWAY || 'https://ipfs.io/ipfs/';

export async function fetchFromIPFS(cid: string): Promise<string> {
  try {
    const response = await fetch(`${NODE_API}/api/v1/ipfs/cat/${cid}`);
    if (response.ok) {
      return await response.text();
    }
  } catch (error) {
    console.warn('Node API unavailable, trying gateway...');
  }

  try {
    const response = await fetch(`${IPFS_GATEWAY}${cid}`);
    if (!response.ok) {
      throw new Error(`Failed to fetch from IPFS gateway: ${response.status}`);
    }
    return response.text();
  } catch (error) {
    console.error('All IPFS fetch methods failed:', error);
    throw error;
  }
}

export async function fetchPaperMetadata(cid: string): Promise<PaperMetadata> {
  const content = await fetchFromIPFS(cid);
  return JSON.parse(content);
}

export async function fetchReview(cid: string): Promise<Review> {
  const content = await fetchFromIPFS(cid);
  return JSON.parse(content);
}

export async function addToIPFS(data: string | Uint8Array): Promise<string> {
  const formData = new FormData();
  if (typeof data === 'string') {
    formData.append('file', new Blob([data], { type: 'application/json' }), 'data.json');
  } else {
    formData.append('file', new Blob([data]), 'data.bin');
  }

  try {
    const response = await fetch(`${NODE_API}/api/v1/ipfs/add`, {
      method: 'POST',
      body: formData,
    });
    if (response.ok) {
      const result = await response.json();
      return result.cid;
    }
  } catch (error) {
    console.warn('Node API unavailable for add');
  }

  throw new Error('Failed to add to IPFS: node API unavailable');
}

export async function addJSONToIPFS(obj: any): Promise<string> {
  return addToIPFS(JSON.stringify(obj));
}

export async function pinToIPFS(cid: string): Promise<void> {
  try {
    await fetch(`${NODE_API}/api/v1/ipfs/pin/${cid}`);
  } catch (error) {
    console.warn('Failed to pin via node API:', error);
  }
}

export function getIPFSGatewayURL(cid: string): string {
  return `${IPFS_GATEWAY}${cid}`;
}

export function getIPFSURL(cid: string): string {
  return `ipfs://${cid}`;
}

export function getNodeAPIURL(): string {
  return NODE_API;
}

export async function getNodeStatus(): Promise<{
  node_id: string;
  addresses: string[];
  peer_count: number;
  ipfs_connected: boolean;
}> {
  const response = await fetch(`${NODE_API}/api/v1/status`);
  if (!response.ok) {
    throw new Error('Node API unavailable');
  }
  return response.json();
}

export async function getPeers(): Promise<{
  peer_id: string;
  peers: string[];
  peer_count: number;
  addresses: string[];
}> {
  const response = await fetch(`${NODE_API}/api/v1/peers`);
  if (!response.ok) {
    throw new Error('Node API unavailable');
  }
  return response.json();
}

export async function decryptReview(
  encryptedData: string,
  privateKey: string
): Promise<ReviewComments> {
  try {
    const response = await fetch('/api/decrypt-review', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        encrypted_data: encryptedData,
        private_key: privateKey,
      }),
    });

    if (!response.ok) {
      throw new Error('Failed to decrypt review');
    }

    return response.json();
  } catch (error) {
    console.error('Decryption error:', error);
    throw error;
  }
}
