import { useQuery } from 'react-query';
import Head from 'next/head';
import Link from 'next/link';
import { ArrowLeft, BookOpen, Zap, HardDrive, Download, Users, Trophy, Clock, TrendingUp, Globe } from 'lucide-react';
import { format } from 'date-fns';
import { SeedNodeStats } from '../types';

const mockSeedNodes: SeedNodeStats[] = [
  {
    node_id: 'QmSeedNode1abcdef1234567890',
    start_time: '2024-01-01T00:00:00Z',
    total_pinned_papers: 156,
    total_bandwidth_mb: 125840,
    total_requests: 45230,
    is_seed: true,
    contribution_score: 125840 + 45230 * 0.01 + 156 * 0.1,
    hot_papers: [
      { doi: '10.5281/zenodo.1234567', pdf_cid: 'Qm...', request_count: 12500, bytes_served: 25000000000, last_requested: '2024-03-10T10:00:00Z', popularity_score: 95.5, review_count: 5 },
      { doi: '10.5281/zenodo.9876543', pdf_cid: 'Qm...', request_count: 8200, bytes_served: 16400000000, last_requested: '2024-03-10T09:30:00Z', popularity_score: 88.2, review_count: 4 },
    ],
  },
  {
    node_id: 'QmSeedNode2ghijkl0987654321',
    start_time: '2024-01-15T12:00:00Z',
    total_pinned_papers: 98,
    total_bandwidth_mb: 87320,
    total_requests: 32100,
    is_seed: true,
    contribution_score: 87320 + 32100 * 0.01 + 98 * 0.1,
    hot_papers: [
      { doi: '10.5281/zenodo.2345678', pdf_cid: 'Qm...', request_count: 9800, bytes_served: 19600000000, last_requested: '2024-03-10T08:00:00Z', popularity_score: 92.1, review_count: 5 },
    ],
  },
  {
    node_id: 'QmSeedNode3mnopqr1357924680',
    start_time: '2024-02-01T08:00:00Z',
    total_pinned_papers: 203,
    total_bandwidth_mb: 156780,
    total_requests: 58900,
    is_seed: true,
    contribution_score: 156780 + 58900 * 0.01 + 203 * 0.1,
    hot_papers: [
      { doi: '10.5281/zenodo.3456789', pdf_cid: 'Qm...', request_count: 15600, bytes_served: 31200000000, last_requested: '2024-03-10T11:00:00Z', popularity_score: 97.3, review_count: 5 },
      { doi: '10.5281/zenodo.4567890', pdf_cid: 'Qm...', request_count: 11200, bytes_served: 22400000000, last_requested: '2024-03-10T07:00:00Z', popularity_score: 90.8, review_count: 4 },
      { doi: '10.5281/zenodo.5678901', pdf_cid: 'Qm...', request_count: 7800, bytes_served: 15600000000, last_requested: '2024-03-09T23:00:00Z', popularity_score: 85.6, review_count: 3 },
    ],
  },
  {
    node_id: 'QmSeedNode4stuvwx0246813579',
    start_time: '2024-02-15T16:00:00Z',
    total_pinned_papers: 76,
    total_bandwidth_mb: 45210,
    total_requests: 18500,
    is_seed: true,
    contribution_score: 45210 + 18500 * 0.01 + 76 * 0.1,
    hot_papers: [],
  },
  {
    node_id: 'QmSeedNode5yzabcd9753108642',
    start_time: '2024-03-01T10:00:00Z',
    total_pinned_papers: 45,
    total_bandwidth_mb: 23450,
    total_requests: 9800,
    is_seed: true,
    contribution_score: 23450 + 9800 * 0.01 + 45 * 0.1,
    hot_papers: [],
  },
].sort((a, b) => b.contribution_score - a.contribution_score);

export default function SeedNodes() {
  const { data: nodes, isLoading } = useQuery('seed-nodes', async () => {
    return mockSeedNodes;
  }, {
    initialData: mockSeedNodes,
  });

  const formatBytes = (bytes: number) => {
    if (bytes >= 1024 * 1024 * 1024) {
      return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    }
    if (bytes >= 1024 * 1024) {
      return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    }
    return `${(bytes / 1024).toFixed(2)} KB`;
  };

  const formatMB = (mb: number) => {
    if (mb >= 1024 * 1024) {
      return `${(mb / (1024 * 1024)).toFixed(2)} PB`;
    }
    if (mb >= 1024) {
      return `${(mb / 1024).toFixed(2)} TB`;
    }
    return `${mb.toFixed(2)} GB`;
  };

  const getRankBadge = (index: number) => {
    if (index === 0) return <Trophy className="h-6 w-6 text-yellow-500" />;
    if (index === 1) return <Trophy className="h-6 w-6 text-gray-400" />;
    if (index === 2) return <Trophy className="h-6 w-6 text-amber-600" />;
    return <span className="w-6 h-6 flex items-center justify-center text-gray-500 font-semibold">{index + 1}</span>;
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <Head>
        <title>Seed Nodes - Academia P2P</title>
      </Head>

      <header className="bg-white shadow-sm border-b border-gray-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <Link href="/" className="text-gray-500 hover:text-gray-700">
                <ArrowLeft className="h-5 w-5" />
              </Link>
              <div className="flex items-center space-x-3">
                <div className="bg-gradient-to-br from-green-500 to-emerald-600 p-2 rounded-lg">
                  <Zap className="h-6 w-6 text-white" />
                </div>
                <div>
                  <h1 className="text-xl font-semibold text-gray-900">Seed Node Ranking</h1>
                  <p className="text-sm text-gray-500">Top contributors to the network</p>
                </div>
              </div>
            </div>
            <nav className="flex items-center space-x-4">
              <Link href="/browse" className="text-gray-600 hover:text-gray-900 px-3 py-2 rounded-md text-sm font-medium">
                Browse Papers
              </Link>
            </nav>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
          <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-500 mb-1">Active Seed Nodes</p>
                <p className="text-3xl font-bold text-gray-900">{nodes?.length}</p>
              </div>
              <div className="bg-green-100 p-3 rounded-lg">
                <Globe className="h-6 w-6 text-green-600" />
              </div>
            </div>
          </div>
          <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-500 mb-1">Total Bandwidth Served</p>
                <p className="text-3xl font-bold text-gray-900">
                  {formatMB(nodes?.reduce((sum, n) => sum + n.total_bandwidth_mb, 0) || 0)}
                </p>
              </div>
              <div className="bg-blue-100 p-3 rounded-lg">
                <Download className="h-6 w-6 text-blue-600" />
              </div>
            </div>
          </div>
          <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-500 mb-1">Total Requests</p>
                <p className="text-3xl font-bold text-gray-900">
                  {(nodes?.reduce((sum, n) => sum + n.total_requests, 0) || 0).toLocaleString()}
                </p>
              </div>
              <div className="bg-purple-100 p-3 rounded-lg">
                <Users className="h-6 w-6 text-purple-600" />
              </div>
            </div>
          </div>
          <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-500 mb-1">Papers Pinned</p>
                <p className="text-3xl font-bold text-gray-900">
                  {nodes?.reduce((sum, n) => sum + n.total_pinned_papers, 0) || 0}
                </p>
              </div>
              <div className="bg-amber-100 p-3 rounded-lg">
                <HardDrive className="h-6 w-6 text-amber-600" />
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 mb-8">
          <h3 className="text-lg font-semibold text-gray-900 mb-6 flex items-center">
            <Trophy className="h-5 w-5 mr-2 text-yellow-500" />
            Top Contributors
          </h3>
          <div className="space-y-4">
            {nodes?.map((node, index) => (
              <div
                key={node.node_id}
                className={`p-4 rounded-lg border transition ${
                  index === 0
                    ? 'bg-yellow-50 border-yellow-200'
                    : index === 1
                    ? 'bg-gray-50 border-gray-200'
                    : index === 2
                    ? 'bg-amber-50 border-amber-200'
                    : 'bg-white border-gray-100 hover:border-blue-200'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-4">
                    {getRankBadge(index)}
                    <div>
                      <div className="font-medium text-gray-900 flex items-center">
                        <Zap className="h-4 w-4 text-green-500 mr-2" />
                        {node.node_id.slice(0, 20)}...
                      </div>
                      <div className="text-sm text-gray-500 mt-1 flex items-center">
                        <Clock className="h-3 w-3 mr-1" />
                        Uptime: {format(new Date(node.start_time), 'MMM d, yyyy')}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center space-x-8 text-sm">
                    <div className="text-center">
                      <div className="font-semibold text-gray-900">{node.total_pinned_papers}</div>
                      <div className="text-gray-500 text-xs">Pinned</div>
                    </div>
                    <div className="text-center">
                      <div className="font-semibold text-gray-900">{formatMB(node.total_bandwidth_mb)}</div>
                      <div className="text-gray-500 text-xs">Served</div>
                    </div>
                    <div className="text-center">
                      <div className="font-semibold text-gray-900">{node.total_requests.toLocaleString()}</div>
                      <div className="text-gray-500 text-xs">Requests</div>
                    </div>
                    <div className="text-center">
                      <div className="font-bold text-blue-600">{node.contribution_score.toFixed(1)}</div>
                      <div className="text-gray-500 text-xs">Score</div>
                    </div>
                  </div>
                </div>
                
                {node.hot_papers && node.hot_papers.length > 0 && (
                  <div className="mt-4 pt-4 border-t border-gray-200">
                    <div className="text-sm font-medium text-gray-700 mb-2 flex items-center">
                      <TrendingUp className="h-4 w-4 mr-1 text-green-500" />
                      Top Hot Papers Seeded
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {node.hot_papers.slice(0, 3).map((paper, pIndex) => (
                        <Link
                          key={paper.doi}
                          href={`/paper/${encodeURIComponent(paper.doi)}`}
                          className="p-3 bg-white rounded-lg border border-gray-200 hover:border-blue-300 transition"
                        >
                          <div className="text-xs font-medium text-blue-600 mb-1 truncate">{paper.doi}</div>
                          <div className="text-xs text-gray-500 flex items-center justify-between">
                            <span>{formatBytes(paper.bytes_served)} served</span>
                            <span className="text-green-600 font-medium">{paper.popularity_score.toFixed(1)}</span>
                          </div>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="bg-gradient-to-r from-green-50 to-emerald-50 rounded-xl p-8 border border-green-200">
          <div className="max-w-3xl">
            <h3 className="text-2xl font-bold text-gray-900 mb-4 flex items-center">
              <Zap className="h-7 w-7 mr-3 text-green-600" />
              Become a Seed Node Contributor
            </h3>
            <p className="text-gray-700 mb-6">
              Help keep academic papers accessible to everyone by running your node as a long-term seed.
              Contribute bandwidth to popular papers and earn reputation in the network.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
              <div className="bg-white rounded-lg p-4">
                <div className="font-semibold text-gray-900 mb-1">Run as Seed</div>
                <div className="text-sm text-gray-600">
                  Start your node with <code className="bg-gray-100 px-2 py-0.5 rounded text-xs">--seed</code> flag
                </div>
              </div>
              <div className="bg-white rounded-lg p-4">
                <div className="font-semibold text-gray-900 mb-1">Sync Mode</div>
                <div className="text-sm text-gray-600">
                  Use <code className="bg-gray-100 px-2 py-0.5 rounded text-xs">sync --seed</code> for automatic hot paper tracking
                </div>
              </div>
              <div className="bg-white rounded-lg p-4">
                <div className="font-semibold text-gray-900 mb-1">Earn Reputation</div>
                <div className="text-sm text-gray-600">
                  Your contribution score is calculated based on bandwidth served
                </div>
              </div>
            </div>
            <div className="bg-white rounded-lg p-4 font-mono text-sm text-gray-700">
              <span className="text-gray-500">$</span> academia-node sync --seed --max-papers 100
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
