import { useState } from 'react';
import { useQuery } from 'react-query';
import Head from 'next/head';
import Link from 'next/link';
import { Search, FileText, Users, Shield, Network, BookOpen, ExternalLink, CheckCircle, Award, Zap } from 'lucide-react';
import { format } from 'date-fns';
import { DOIRecord } from '../types';

const mockPapers: DOIRecord[] = [
  {
    doi: '10.5281/zenodo.1234567',
    paper_cid: 'QmXoypizjW3WknFiJnKLwHCnL72vedxjQkDDP1mXWo6uco',
    metadata_cid: 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
    pdf_cid: 'QmW2WQi7j6c7UgJTarActp7tDNikE4B2qXtFCfLPdsgaTQ',
    registered_at: '2024-01-15T10:30:00Z',
    owner_pubkey: '04a1b2c3d4e5f6...',
    review_count: 3,
    zkp_verified_reviews: 3,
    zkp_aggregate_hash: 'QmZKP123abc...',
    zkp_verification_url: '/api/v1/zkp/verify/10.5281/zenodo.1234567',
    is_verified_published: true,
  },
  {
    doi: '10.5281/zenodo.7654321',
    paper_cid: 'Qmabc123def456ghi789jkl012mno345pqr678stu901vwx',
    metadata_cid: 'Qmxyz098zyx765wvu432tsr098qpo765nml432kjh109gfe',
    pdf_cid: 'Qmnml987kjh654gfe321dcb098azy765xwv432uts098rqp',
    registered_at: '2024-02-20T14:45:00Z',
    owner_pubkey: '04f6e5d4c3b2a1...',
    review_count: 2,
    zkp_verified_reviews: 0,
    zkp_aggregate_hash: '',
    zkp_verification_url: '',
    is_verified_published: false,
  },
  {
    doi: '10.5281/zenodo.9876543',
    paper_cid: 'Qmdef678ghi901jkl234mno567pqr890stu123vwx456yza',
    metadata_cid: 'Qmvwx456yza789bcd012efg345hij678klm901nop234qrs',
    pdf_cid: 'Qmtuv678wxy901zab234cde567fgh890ijk123lmn456opq',
    registered_at: '2024-03-05T08:15:00Z',
    owner_pubkey: '04c3d4e5f6a1b2...',
    review_count: 5,
    zkp_verified_reviews: 4,
    zkp_aggregate_hash: 'QmZKP456def...',
    zkp_verification_url: '/api/v1/zkp/verify/10.5281/zenodo.9876543',
    is_verified_published: true,
  },
];

export default function Home() {
  const [searchQuery, setSearchQuery] = useState('');

  const { data: papers, isLoading } = useQuery('papers', async () => {
    return mockPapers;
  }, {
    initialData: mockPapers,
  });

  const filteredPapers = papers?.filter(paper =>
    paper.doi.toLowerCase().includes(searchQuery.toLowerCase())
  ) || [];

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-white">
      <Head>
        <title>Academia P2P - Decentralized Academic Publishing</title>
        <meta name="description" content="A censorship-resistant academic paper publishing platform" />
      </Head>

      <header className="bg-white shadow-sm border-b border-gray-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <div className="bg-gradient-to-br from-blue-600 to-purple-600 p-2 rounded-lg">
                <BookOpen className="h-8 w-8 text-white" />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-gray-900">Academia P2P</h1>
                <p className="text-sm text-gray-500">Decentralized Academic Publishing Network</p>
              </div>
            </div>
            <nav className="flex items-center space-x-4">
              <Link href="/browse" className="text-gray-600 hover:text-gray-900 px-3 py-2 rounded-md text-sm font-medium">
                Browse
              </Link>
              <Link href="/seed-nodes" className="text-gray-600 hover:text-gray-900 px-3 py-2 rounded-md text-sm font-medium">
                Seed Nodes
              </Link>
              <Link href="/submit" className="bg-blue-600 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-blue-700 transition">
                Submit Paper
              </Link>
            </nav>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <section className="text-center mb-16">
          <h2 className="text-4xl font-bold text-gray-900 mb-4">
            Censorship-Resistant<br />
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-purple-600">
              Academic Publishing
            </span>
          </h2>
          <p className="text-xl text-gray-600 max-w-2xl mx-auto mb-8">
            Publish, review, and access academic papers on a decentralized network.
            Your research stays accessible, verified, and uncensored forever.
          </p>

          <div className="max-w-2xl mx-auto">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 h-5 w-5 text-gray-400" />
              <input
                type="text"
                placeholder="Search by DOI, title, or author..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-12 pr-4 py-4 rounded-xl border border-gray-200 shadow-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-lg"
              />
            </div>
          </div>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-16">
          <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100">
            <div className="bg-blue-100 w-12 h-12 rounded-lg flex items-center justify-center mb-4">
              <Network className="h-6 w-6 text-blue-600" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">P2P Network</h3>
            <p className="text-gray-600 text-sm">
              Built on libp2p for a truly decentralized network. No single point of failure.
            </p>
          </div>

          <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100">
            <div className="bg-purple-100 w-12 h-12 rounded-lg flex items-center justify-center mb-4">
              <Shield className="h-6 w-6 text-purple-600" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">Blind Reviews</h3>
            <p className="text-gray-600 text-sm">
              ECIES encrypted peer reviews. Only authors can decrypt reviewer comments.
            </p>
          </div>

          <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100">
            <div className="bg-indigo-100 w-12 h-12 rounded-lg flex items-center justify-center mb-4">
              <Award className="h-6 w-6 text-indigo-600" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">Zero-Knowledge Proofs</h3>
            <p className="text-gray-600 text-sm">
              Verify review eligibility without revealing content. Privacy-preserving verification.
            </p>
          </div>

          <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100">
            <div className="bg-green-100 w-12 h-12 rounded-lg flex items-center justify-center mb-4">
              <Zap className="h-6 w-6 text-green-600" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">Seed Nodes</h3>
            <p className="text-gray-600 text-sm">
              Contribute bandwidth to popular papers. Earn reputation for network contribution.
            </p>
          </div>
        </section>

        <section>
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-2xl font-bold text-gray-900">Recent Publications</h3>
            <Link href="/browse" className="text-blue-600 hover:text-blue-700 text-sm font-medium flex items-center">
              View all <ExternalLink className="ml-1 h-4 w-4" />
            </Link>
          </div>

          <div className="space-y-4">
            {isLoading ? (
              <div className="text-center py-12 text-gray-500">Loading papers...</div>
            ) : filteredPapers.length === 0 ? (
              <div className="text-center py-12 text-gray-500">
                No papers found matching your search.
              </div>
            ) : (
              filteredPapers.map((paper) => (
                <Link key={paper.doi} href={`/paper/${encodeURIComponent(paper.doi)}`}>
                  <div className="paper-card bg-white rounded-xl p-6 shadow-sm border border-gray-100 cursor-pointer hover:border-blue-200">
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <div className="flex items-center space-x-2 mb-2 flex-wrap">
                          <span className="bg-blue-50 text-blue-700 text-xs font-medium px-2 py-1 rounded">
                            {paper.doi}
                          </span>
                          <span className="text-gray-400 text-sm">
                            {format(new Date(paper.registered_at), 'MMM d, yyyy')}
                          </span>
                          {paper.is_verified_published && paper.zkp_verified_reviews >= 3 && (
                            <span className="inline-flex items-center bg-green-50 text-green-700 text-xs font-medium px-2 py-1 rounded-full">
                              <CheckCircle className="h-3 w-3 mr-1" />
                              ZKP Verified: {paper.zkp_verified_reviews}/{paper.review_count}
                            </span>
                          )}
                        </div>
                        <h4 className="text-lg font-semibold text-gray-900 mb-2">
                          Research Paper #{paper.doi.split('/').pop()}
                        </h4>
                        <p className="text-gray-600 text-sm mb-4 line-clamp-2">
                          A groundbreaking research contribution published on the decentralized Academia P2P network.
                          Available for peer review and verification.
                        </p>
                        <div className="flex items-center space-x-4 text-sm text-gray-500">
                          <div className="flex items-center space-x-1">
                            <FileText className="h-4 w-4" />
                            <span>PDF: {paper.pdf_cid.slice(0, 16)}...</span>
                          </div>
                          <div className="flex items-center space-x-1">
                            <Users className="h-4 w-4" />
                            <span>{paper.review_count} reviews</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </Link>
              ))
            )}
          </div>
        </section>
      </main>

      <footer className="bg-gray-50 border-t border-gray-100 mt-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <BookOpen className="h-6 w-6 text-blue-600" />
              <span className="font-semibold text-gray-900">Academia P2P</span>
            </div>
            <p className="text-sm text-gray-500">
              Building a censorship-resistant future for academic publishing
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
