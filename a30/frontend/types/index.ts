export interface Author {
  name: string;
  email: string;
  affiliation: string;
  pubkey: string;
}

export interface PaperMetadata {
  doi: string;
  title: string;
  authors: Author[];
  abstract: string;
  keywords: string[];
  published_at: string;
  pdf_hash: string;
  metadata_hash: string;
  signature: string;
  author_pubkey: string;
}

export interface ReviewComments {
  summary: string;
  strengths: string;
  weaknesses: string;
  suggestions: string;
  decision: string;
}

export interface Review {
  review_id: string;
  doi: string;
  encrypted_comments: string;
  rating: number;
  reviewer_pubkey: string;
  blind_signature: string;
  timestamp: string;
  comments_hash: string;
  zkp_commitment: string;
  zkp_proof: string;
  zkp_threshold: number;
  zkp_verified: boolean;
}

export interface DOIRecord {
  doi: string;
  paper_cid: string;
  metadata_cid: string;
  pdf_cid: string;
  registered_at: string;
  owner_pubkey: string;
  review_count: number;
  zkp_verified_reviews: number;
  zkp_aggregate_hash: string;
  zkp_verification_url: string;
  is_verified_published: boolean;
}

export interface ZKPVerificationResult {
  valid: boolean;
  total_reviews: number;
  passing_reviews: number;
  min_threshold: number;
  message: string;
  verified_at: string;
}

export interface SeedNodeStats {
  node_id: string;
  start_time: string;
  total_pinned_papers: number;
  total_bandwidth_mb: number;
  total_requests: number;
  is_seed: boolean;
  contribution_score: number;
  hot_papers: HotPaper[];
}

export interface HotPaper {
  doi: string;
  pdf_cid: string;
  request_count: number;
  bytes_served: number;
  last_requested: string;
  popularity_score: number;
  review_count: number;
}
