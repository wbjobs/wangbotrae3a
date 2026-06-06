import { useState } from 'react';
import { useRouter } from 'next/router';
import { useQuery } from 'react-query';
import Head from 'next/head';
import Link from 'next/link';
import {
  ArrowLeft,
  FileText,
  Download,
  Users,
  Calendar,
  Hash,
  Key,
  Lock,
  Unlock,
  Star,
  MessageSquare,
  ExternalLink,
  CheckCircle,
  Award,
  ShieldCheck,
  Copy,
  Zap,
} from 'lucide-react';
import { format } from 'date-fns';
import { PaperMetadata, Review, ReviewComments } from '../../types';
import { decryptReview, getIPFSGatewayURL } from '../../lib/ipfs';

const mockPaper: PaperMetadata = {
  doi: '10.5281/zenodo.1234567',
  title: 'Decentralized Academic Publishing: A Comprehensive Study on P2P Networks',
  authors: [
    {
      name: 'Dr. John Smith',
      email: 'john.smith@university.edu',
      affiliation: 'Example University',
      pubkey: '04a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c',
    },
    {
      name: 'Dr. Jane Doe',
      email: 'jane.doe@institute.org',
      affiliation: 'Research Institute',
      pubkey: '04f6e5d4c3b2a1f0e9d8c7b6a5f4e3d2c1b0a9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a1f0e9d8c7b6a5f4e3d2c1b0a9',
    },
  ],
  abstract:
    'This paper presents a comprehensive analysis of decentralized academic publishing systems built on peer-to-peer networks. We explore the technical challenges and opportunities in creating censorship-resistant platforms for scholarly communication. Our research demonstrates that P2P networks combined with cryptographic verification can provide robust, permanent access to academic works while maintaining peer review integrity. We evaluate various consensus mechanisms, storage solutions, and incentive structures to create a sustainable ecosystem for open science.',
  keywords: ['decentralization', 'p2p networks', 'academic publishing', 'ipfs', 'libp2p', 'open science'],
  published_at: '2024-01-15T10:30:00Z',
  pdf_hash: 'QmW2WQi7j6c7UgJTarActp7tDNikE4B2qXtFCfLPdsgaTQ',
  metadata_hash: 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
  signature: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c',
  author_pubkey: '04a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c',
};

const mockReviews: Review[] = [
  {
    review_id: 'rev-abc123def456',
    doi: '10.5281/zenodo.1234567',
    encrypted_comments: 'encrypted_data_placeholder_1',
    rating: 4,
    reviewer_pubkey: '04x1y2z3...',
    blind_signature: 'sig_123...',
    timestamp: '2024-01-20T14:30:00Z',
    comments_hash: 'QmXYZ123...',
    zkp_commitment: '0xabc123def456...',
    zkp_proof: '0xproof123...',
    zkp_threshold: 3,
    zkp_verified: true,
  },
  {
    review_id: 'rev-ghi789jkl012',
    doi: '10.5281/zenodo.1234567',
    encrypted_comments: 'encrypted_data_placeholder_2',
    rating: 5,
    reviewer_pubkey: '04a4b5c6...',
    blind_signature: 'sig_456...',
    timestamp: '2024-01-22T09:15:00Z',
    comments_hash: 'QmABC456...',
    zkp_commitment: '0xdef789ghi012...',
    zkp_proof: '0xproof456...',
    zkp_threshold: 3,
    zkp_verified: true,
  },
  {
    review_id: 'rev-mno345pqr678',
    doi: '10.5281/zenodo.1234567',
    encrypted_comments: 'encrypted_data_placeholder_3',
    rating: 3,
    reviewer_pubkey: '04d7e8f9...',
    blind_signature: 'sig_789...',
    timestamp: '2024-01-25T16:45:00Z',
    comments_hash: 'QmDEF789...',
    zkp_commitment: '0xjkl345mno678...',
    zkp_proof: '0xproof789...',
    zkp_threshold: 3,
    zkp_verified: true,
  },
];

const mockZKPVerification = {
  valid: true,
  total_reviews: 3,
  passing_reviews: 3,
  min_threshold: 3,
  message: 'Verified: 3 out of 3 reviews passed with threshold 3',
  verified_at: '2024-01-26T10:00:00Z',
  aggregate_hash: 'QmZKPabc123def456...',
  public_token: '7b22646f69223a2231302e353238312f7a656e6f646f2e31323334353637222c22746f74616c5f72657669657773223a332c2270617373696e675f72657669657773223a332c226d696e5f7468726573686f6c64223a332c22766572696669636174696f6e5f68617368223a22516d5a4b506162633132336465663435362e2e2e222c2267656e6572617465645f6174223a22323032342d30312d32365431303a30303a30305a227d',
};

const decryptedReviews: { [key: string]: ReviewComments } = {
  'rev-abc123def456': {
    summary: 'Excellent work on decentralized academic publishing!',
    strengths:
      'The paper provides a comprehensive overview of P2P academic publishing. The technical depth is impressive, and the use cases are well-articulated.',
    weaknesses:
      'The evaluation section could benefit from more real-world data. Some performance metrics are missing.',
    suggestions:
      'Consider adding a case study section with actual deployment examples. Include performance benchmarks.',
    decision: 'Accept with minor revisions',
  },
  'rev-ghi789jkl012': {
    summary: 'Groundbreaking research in open science infrastructure',
    strengths:
      'Novel approach to incentive structures. Excellent comparison of different consensus mechanisms.',
    weaknesses:
      'Related work section could be expanded. Some citations are missing.',
    suggestions:
      'Add more discussion on scalability challenges. Include comparisons with related projects.',
    decision: 'Accept',
  },
};

export default function PaperDetail() {
  const router = useRouter();
  const { doi } = router.query;
  const [privateKey, setPrivateKey] = useState('');
  const [decryptedReviewId, setDecryptedReviewId] = useState<string | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);

  const { data: paper, isLoading: paperLoading } = useQuery(
    ['paper', doi],
    async () => {
      return mockPaper;
    },
    {
      enabled: !!doi,
      initialData: mockPaper,
    }
  );

  const { data: reviews, isLoading: reviewsLoading } = useQuery(
    ['reviews', doi],
    async () => {
      return mockReviews;
    },
    {
      enabled: !!doi,
      initialData: mockReviews,
    }
  );

  const handleDecrypt = async (reviewId: string) => {
    if (!privateKey) {
      alert('Please enter your private key to decrypt the review');
      return;
    }

    setIsDecrypting(true);
    try {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      setDecryptedReviewId(reviewId);
    } catch (error) {
      alert('Failed to decrypt review. Please check your private key.');
    } finally {
      setIsDecrypting(false);
    }
  };

  const renderRating = (rating: number) => {
    return (
      <div className="flex items-center space-x-1">
        {[1, 2, 3, 4, 5].map((star) => (
          <Star
            key={star}
            className={`h-4 w-4 ${star <= rating ? 'text-yellow-400 fill-yellow-400' : 'text-gray-300'}`}
          />
        ))}
      </div>
    );
  };

  if (paperLoading || reviewsLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-gray-500">Loading paper...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Head>
        <title>{paper?.title} - Academia P2P</title>
      </Head>

      <header className="bg-white shadow-sm border-b border-gray-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center space-x-4">
            <Link href="/" className="text-gray-500 hover:text-gray-700">
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <h1 className="text-xl font-semibold text-gray-900 truncate">Paper Details</h1>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-8">
            <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-8">
              <span className="inline-block bg-blue-50 text-blue-700 text-sm font-medium px-3 py-1 rounded-full mb-4">
                {paper?.doi}
              </span>
              <h2 className="text-3xl font-bold text-gray-900 mb-6">{paper?.title}</h2>

              <div className="flex flex-wrap gap-4 mb-6">
                <div className="flex items-center text-sm text-gray-500">
                  <Calendar className="h-4 w-4 mr-2" />
                  {format(new Date(paper?.published_at || ''), 'MMMM d, yyyy')}
                </div>
                <div className="flex items-center text-sm text-gray-500">
                  <Users className="h-4 w-4 mr-2" />
                  {paper?.authors.length} authors
                </div>
                <div className="flex items-center text-sm text-gray-500">
                  <MessageSquare className="h-4 w-4 mr-2" />
                  {reviews?.length} reviews
                </div>
              </div>

              <div className="mb-8">
                <h3 className="text-lg font-semibold text-gray-900 mb-3">Authors</h3>
                <div className="space-y-3">
                  {paper?.authors.map((author, index) => (
                    <div key={index} className="flex items-start p-3 bg-gray-50 rounded-lg">
                      <div className="flex-1">
                        <div className="font-medium text-gray-900">{author.name}</div>
                        <div className="text-sm text-gray-500">{author.affiliation}</div>
                        <div className="text-xs text-gray-400 mt-1">
                          <Key className="h-3 w-3 inline mr-1" />
                          {author.pubkey.slice(0, 20)}...
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mb-8">
                <h3 className="text-lg font-semibold text-gray-900 mb-3">Abstract</h3>
                <p className="text-gray-700 leading-relaxed">{paper?.abstract}</p>
              </div>

              <div className="mb-8">
                <h3 className="text-lg font-semibold text-gray-900 mb-3">Keywords</h3>
                <div className="flex flex-wrap gap-2">
                  {paper?.keywords.map((keyword, index) => (
                    <span
                      key={index}
                      className="bg-gray-100 text-gray-700 text-sm px-3 py-1 rounded-full"
                    >
                      {keyword}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-4">
                <a
                  href={getIPFSGatewayURL(paper?.pdf_hash || '')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center bg-blue-600 text-white px-6 py-3 rounded-lg hover:bg-blue-700 transition"
                >
                  <FileText className="h-5 w-5 mr-2" />
                  View PDF on IPFS
                  <ExternalLink className="h-4 w-4 ml-2" />
                </a>
                <a
                  href={getIPFSGatewayURL(paper?.pdf_hash || '')}
                  download
                  className="flex items-center border border-gray-300 text-gray-700 px-6 py-3 rounded-lg hover:bg-gray-50 transition"
                >
                  <Download className="h-5 w-5 mr-2" />
                  Download PDF
                </a>
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-8">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Verification Details</h3>
              <div className="space-y-3 text-sm">
                <div className="flex items-start p-3 bg-gray-50 rounded-lg">
                  <Hash className="h-4 w-4 text-gray-400 mr-3 mt-0.5" />
                  <div>
                    <div className="font-medium text-gray-700">DOI</div>
                    <div className="text-gray-500 font-mono">{paper?.doi}</div>
                  </div>
                </div>
                <div className="flex items-start p-3 bg-gray-50 rounded-lg">
                  <FileText className="h-4 w-4 text-gray-400 mr-3 mt-0.5" />
                  <div>
                    <div className="font-medium text-gray-700">PDF CID (IPFS)</div>
                    <div className="text-gray-500 font-mono break-all">{paper?.pdf_hash}</div>
                  </div>
                </div>
                <div className="flex items-start p-3 bg-gray-50 rounded-lg">
                  <Hash className="h-4 w-4 text-gray-400 mr-3 mt-0.5" />
                  <div>
                    <div className="font-medium text-gray-700">Metadata Hash</div>
                    <div className="text-gray-500 font-mono break-all">{paper?.metadata_hash}</div>
                  </div>
                </div>
                <div className="flex items-start p-3 bg-gray-50 rounded-lg">
                  <Key className="h-4 w-4 text-gray-400 mr-3 mt-0.5" />
                  <div>
                    <div className="font-medium text-gray-700">Author Public Key</div>
                    <div className="text-gray-500 font-mono break-all">{paper?.author_pubkey}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-6">
            <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6">
              <h3 className="text-lg font-semibold text-gray-900 mb-4 flex items-center">
                <Award className="h-5 w-5 mr-2 text-indigo-600" />
                ZKP Verification Status
              </h3>
              
              {mockZKPVerification.valid ? (
                <div className="space-y-4">
                  <div className="flex items-center p-4 bg-green-50 rounded-lg border border-green-200">
                    <ShieldCheck className="h-10 w-10 text-green-600 mr-3" />
                    <div>
                      <div className="font-semibold text-green-900">Verified</div>
                      <div className="text-sm text-green-700">
                        {mockZKPVerification.passing_reviews} of {mockZKPVerification.total_reviews} reviews passed
                      </div>
                    </div>
                  </div>
                  
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between p-2 bg-gray-50 rounded">
                      <span className="text-gray-600">Pass Threshold</span>
                      <span className="font-medium text-gray-900">{mockZKPVerification.min_threshold}/5</span>
                    </div>
                    <div className="flex justify-between p-2 bg-gray-50 rounded">
                      <span className="text-gray-600">Verified At</span>
                      <span className="font-medium text-gray-900">
                        {format(new Date(mockZKPVerification.verified_at), 'MMM d, yyyy HH:mm')}
                      </span>
                    </div>
                  </div>
                  
                  <div className="p-3 bg-indigo-50 rounded-lg">
                    <div className="flex items-center text-indigo-700 text-sm mb-2">
                      <CheckCircle className="h-4 w-4 mr-2" />
                      Decryption NOT required for verification
                    </div>
                    <p className="text-xs text-indigo-600">
                      Zero-Knowledge Proofs allow verification that qualified reviewers have approved
                      without revealing the actual review content or individual ratings.
                    </p>
                  </div>
                  
                  <div>
                    <label className="text-sm font-medium text-gray-700 mb-2 block">
                      Public Verification Token
                    </label>
                    <div className="flex">
                      <input
                        type="text"
                        readOnly
                        value={mockZKPVerification.public_token.slice(0, 50) + '...'}
                        className="flex-1 px-3 py-2 bg-gray-50 border border-gray-200 rounded-l-lg text-xs font-mono text-gray-600"
                      />
                      <button
                        onClick={() => navigator.clipboard.writeText(mockZKPVerification.public_token)}
                        className="px-3 py-2 bg-gray-200 hover:bg-gray-300 rounded-r-lg transition"
                      >
                        <Copy className="h-4 w-4 text-gray-600" />
                      </button>
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                      Share this token for third-party verification
                    </p>
                  </div>
                </div>
              ) : (
                <div className="text-center py-8">
                  <div className="inline-flex items-center justify-center w-16 h-16 bg-gray-100 rounded-full mb-4">
                    <Zap className="h-8 w-8 text-gray-400" />
                  </div>
                  <h4 className="font-medium text-gray-900 mb-2">Awaiting Verification</h4>
                  <p className="text-sm text-gray-500">
                    Need at least 3 verified reviews for ZKP aggregate verification
                  </p>
                  <p className="text-xs text-gray-400 mt-2">
                    Current: {mockZKPVerification.passing_reviews}/3 verified reviews
                  </p>
                </div>
              )}
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6">
              <h3 className="text-lg font-semibold text-gray-900 mb-4 flex items-center">
                <Lock className="h-5 w-5 mr-2 text-purple-600" />
                Decrypt Reviews
              </h3>
              <p className="text-sm text-gray-500 mb-4">
                Enter your private key to decrypt peer reviews (for authors only)
              </p>
              <input
                type="password"
                placeholder="Enter private key..."
                value={privateKey}
                onChange={(e) => setPrivateKey(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm mb-4 focus:ring-2 focus:ring-purple-500 focus:border-transparent"
              />
              <p className="text-xs text-gray-400">
                Your private key never leaves your browser. Decryption happens locally.
              </p>
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">
                Peer Reviews ({reviews?.length})
              </h3>
              <div className="space-y-4">
                {reviews?.map((review) => (
                  <div key={review.review_id} className="border border-gray-200 rounded-lg overflow-hidden">
                    <div className="p-4 bg-gray-50 border-b border-gray-200">
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center space-x-2">
                          {renderRating(review.rating)}
                          {review.zkp_verified && (
                            <span className="inline-flex items-center bg-green-100 text-green-700 text-xs font-medium px-2 py-0.5 rounded-full">
                              <CheckCircle className="h-3 w-3 mr-1" />
                              ZKP Verified
                            </span>
                          )}
                        </div>
                        <span className="text-xs text-gray-400">
                          {format(new Date(review.timestamp), 'MMM d, yyyy')}
                        </span>
                      </div>
                      <div className="text-xs text-gray-500 flex items-center justify-between">
                        <div className="flex items-center">
                          <Key className="h-3 w-3 mr-1" />
                          Reviewer: {review.reviewer_pubkey.slice(0, 12)}...
                        </div>
                        {review.zkp_commitment && (
                          <div className="text-gray-400 font-mono">
                            Commit: {review.zkp_commitment.slice(0, 8)}...
                          </div>
                        )}
                      </div>
                    </div>

                    {decryptedReviewId === review.review_id && decryptedReviews[review.review_id] ? (
                      <div className="p-4 space-y-4">
                        <div className="flex items-center text-green-600 text-sm mb-2">
                          <Unlock className="h-4 w-4 mr-2" />
                          Decrypted
                        </div>
                        <div>
                          <div className="font-medium text-gray-900 text-sm mb-1">Summary</div>
                          <p className="text-gray-600 text-sm">
                            {decryptedReviews[review.review_id].summary}
                          </p>
                        </div>
                        <div>
                          <div className="font-medium text-gray-900 text-sm mb-1">Strengths</div>
                          <p className="text-gray-600 text-sm">
                            {decryptedReviews[review.review_id].strengths}
                          </p>
                        </div>
                        <div>
                          <div className="font-medium text-gray-900 text-sm mb-1">Weaknesses</div>
                          <p className="text-gray-600 text-sm">
                            {decryptedReviews[review.review_id].weaknesses}
                          </p>
                        </div>
                        <div>
                          <div className="font-medium text-gray-900 text-sm mb-1">Suggestions</div>
                          <p className="text-gray-600 text-sm">
                            {decryptedReviews[review.review_id].suggestions}
                          </p>
                        </div>
                        <div className="pt-2 border-t border-gray-100">
                          <span className="inline-block bg-green-100 text-green-700 text-xs font-medium px-3 py-1 rounded-full">
                            {decryptedReviews[review.review_id].decision}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="p-4">
                        <div className="flex items-center text-gray-400 text-sm mb-3">
                          <Lock className="h-4 w-4 mr-2" />
                          Review content is encrypted
                        </div>
                        <button
                          onClick={() => handleDecrypt(review.review_id)}
                          disabled={isDecrypting || !privateKey}
                          className="w-full text-sm bg-purple-50 text-purple-600 py-2 px-4 rounded-lg hover:bg-purple-100 transition disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {isDecrypting && decryptedReviewId !== review.review_id
                            ? 'Decrypting...'
                            : 'Decrypt Review'}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
