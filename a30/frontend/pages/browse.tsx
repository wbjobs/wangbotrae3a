import { useState } from 'react';
import { useQuery } from 'react-query';
import Head from 'next/head';
import Link from 'next/link';
import { Search, FileText, Users, Calendar, BookOpen, ArrowLeft, ChevronLeft, ChevronRight, CheckCircle, Zap } from 'lucide-react';
import { format } from 'date-fns';
import { DOIRecord } from '../types';

const allMockPapers: DOIRecord[] = Array.from({ length: 20 }, (_, i) => ({
  doi: `10.5281/zenodo.${1234567 + i}`,
  paper_cid: `Qm${Math.random().toString(36).substring(2, 46)}`,
  metadata_cid: `Qm${Math.random().toString(36).substring(2, 46)}`,
  pdf_cid: `Qm${Math.random().toString(36).substring(2, 46)}`,
  registered_at: new Date(2024, 0, 15 + i).toISOString(),
  owner_pubkey: `04${Math.random().toString(36).substring(2, 66)}`,
  review_count: Math.floor(Math.random() * 5) + 1,
  zkp_verified_reviews: i % 3 === 0 ? 3 : Math.floor(Math.random() * 3),
  zkp_aggregate_hash: i % 3 === 0 ? `QmZKP${Math.random().toString(36).substring(2, 16)}` : '',
  zkp_verification_url: i % 3 === 0 ? `/api/v1/zkp/verify/10.5281/zenodo.${1234567 + i}` : '',
  is_verified_published: i % 3 === 0,
}));

const ITEMS_PER_PAGE = 8;

export default function Browse() {
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  const { data: papers, isLoading } = useQuery(
    ['browse-papers', currentPage, searchQuery],
    async () => {
      const filtered = allMockPapers.filter(paper =>
        paper.doi.toLowerCase().includes(searchQuery.toLowerCase())
      );
      
      const start = (currentPage - 1) * ITEMS_PER_PAGE;
      const end = start + ITEMS_PER_PAGE;
      
      return {
        papers: filtered.slice(start, end),
        total: filtered.length,
        totalPages: Math.ceil(filtered.length / ITEMS_PER_PAGE),
      };
    },
    {
      initialData: {
        papers: allMockPapers.slice(0, ITEMS_PER_PAGE),
        total: allMockPapers.length,
        totalPages: Math.ceil(allMockPapers.length / ITEMS_PER_PAGE),
      },
    }
  );

  const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(e.target.value);
    setCurrentPage(1);
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <Head>
        <title>Browse Papers - Academia P2P</title>
      </Head>

      <header className="bg-white shadow-sm border-b border-gray-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <Link href="/" className="text-gray-500 hover:text-gray-700">
                <ArrowLeft className="h-5 w-5" />
              </Link>
              <div className="flex items-center space-x-3">
                <div className="bg-gradient-to-br from-blue-600 to-purple-600 p-2 rounded-lg">
                  <BookOpen className="h-6 w-6 text-white" />
                </div>
                <h1 className="text-xl font-semibold text-gray-900">Browse Papers</h1>
              </div>
            </div>
            <nav className="flex items-center space-x-4">
              <Link href="/seed-nodes" className="text-gray-600 hover:text-gray-900 px-3 py-2 rounded-md text-sm font-medium flex items-center">
                <Zap className="h-4 w-4 mr-2" />
                Seed Nodes
              </Link>
            </nav>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-8">
          <div className="relative max-w-2xl">
            <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 h-5 w-5 text-gray-400" />
            <input
              type="text"
              placeholder="Search by DOI..."
              value={searchQuery}
              onChange={handleSearch}
              className="w-full pl-12 pr-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>
        </div>

        <div className="flex items-center justify-between mb-6">
          <p className="text-sm text-gray-500">
            Showing {Math.min(currentPage * ITEMS_PER_PAGE, papers?.total || 0)} of {papers?.total} papers
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
          {isLoading ? (
            <div className="col-span-full text-center py-12 text-gray-500">Loading papers...</div>
          ) : papers?.papers.length === 0 ? (
            <div className="col-span-full text-center py-12 text-gray-500">
              No papers found matching your search.
            </div>
          ) : (
            papers?.papers.map((paper) => (
              <Link key={paper.doi} href={`/paper/${encodeURIComponent(paper.doi)}`}>
                <div className="paper-card bg-white rounded-xl p-6 shadow-sm border border-gray-100 cursor-pointer hover:border-blue-200 h-full">
                  <div className="flex items-center space-x-2 mb-3 flex-wrap">
                    <span className="bg-blue-50 text-blue-700 text-xs font-medium px-2 py-1 rounded">
                      {paper.doi.split('/')[1]}
                    </span>
                    <span className="text-gray-400 text-xs">
                      {format(new Date(paper.registered_at), 'MMM d, yyyy')}
                    </span>
                    {paper.is_verified_published && paper.zkp_verified_reviews >= 3 && (
                      <span className="inline-flex items-center bg-green-50 text-green-700 text-xs font-medium px-2 py-1 rounded-full">
                        <CheckCircle className="h-3 w-3 mr-1" />
                        ZKP Verified
                      </span>
                    )}
                  </div>
                  <h3 className="text-lg font-semibold text-gray-900 mb-2 line-clamp-2">
                    Research Paper on Decentralized Systems and Open Science #{paper.doi.split('/').pop()}
                  </h3>
                  <p className="text-gray-600 text-sm mb-4 line-clamp-2">
                    A comprehensive study exploring the intersection of peer-to-peer networks,
                    cryptographic verification, and academic publishing in the digital age.
                  </p>
                  <div className="flex items-center justify-between text-xs text-gray-500">
                    <div className="flex items-center space-x-1">
                      <FileText className="h-4 w-4" />
                      <span>{paper.pdf_cid.slice(0, 10)}...</span>
                    </div>
                    <div className="flex items-center space-x-1">
                      <Users className="h-4 w-4" />
                      <span>{paper.review_count} reviews</span>
                    </div>
                    <div className="flex items-center space-x-1">
                      <Calendar className="h-4 w-4" />
                      <span>{format(new Date(paper.registered_at), 'yyyy')}</span>
                    </div>
                  </div>
                </div>
              </Link>
            ))
          )}
        </div>

        {(papers?.totalPages || 0) > 1 && (
          <div className="flex items-center justify-center space-x-2">
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="p-2 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            
            {Array.from({ length: papers?.totalPages || 0 }, (_, i) => i + 1).map((page) => (
              <button
                key={page}
                onClick={() => setCurrentPage(page)}
                className={`w-10 h-10 rounded-lg text-sm font-medium transition ${
                  currentPage === page
                    ? 'bg-blue-600 text-white'
                    : 'border border-gray-200 text-gray-600 hover:bg-gray-50'
                }`}
              >
                {page}
              </button>
            ))}
            
            <button
              onClick={() => setCurrentPage((p) => Math.min(papers?.totalPages || 1, p + 1))}
              disabled={currentPage === (papers?.totalPages || 1)}
              className="p-2 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
