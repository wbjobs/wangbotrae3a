import { useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import {
  ArrowLeft,
  BookOpen,
  Upload,
  Plus,
  X,
  FileText,
  Key,
  CheckCircle,
  AlertCircle,
} from 'lucide-react';

export default function Submit() {
  const [step, setStep] = useState(1);
  const [formData, setFormData] = useState({
    title: '',
    abstract: '',
    authors: [{ name: '', email: '', affiliation: '', pubkey: '' }],
    keywords: '',
    doi: '',
  });
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<{
    success: boolean;
    doi?: string;
    pdfCid?: string;
    error?: string;
  } | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && file.type === 'application/pdf') {
      setSelectedFile(file);
    }
  };

  const addAuthor = () => {
    setFormData({
      ...formData,
      authors: [...formData.authors, { name: '', email: '', affiliation: '', pubkey: '' }],
    });
  };

  const removeAuthor = (index: number) => {
    if (formData.authors.length > 1) {
      setFormData({
        ...formData,
        authors: formData.authors.filter((_, i) => i !== index),
      });
    }
  };

  const updateAuthor = (index: number, field: string, value: string) => {
    const newAuthors = [...formData.authors];
    (newAuthors[index] as any)[field] = value;
    setFormData({ ...formData, authors: newAuthors });
  };

  const handleSubmit = async () => {
    if (!selectedFile) {
      alert('Please select a PDF file');
      return;
    }

    setIsSubmitting(true);
    try {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      
      setSubmitResult({
        success: true,
        doi: formData.doi || '10.5281/zenodo.' + Math.random().toString(36).substring(2, 9),
        pdfCid: 'Qm' + Math.random().toString(36).substring(2, 46),
      });
      setStep(4);
    } catch (error) {
      setSubmitResult({
        success: false,
        error: 'Failed to submit paper. Please try again.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderStep1 = () => (
    <div className="space-y-6">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">Paper Title *</label>
        <input
          type="text"
          value={formData.title}
          onChange={(e) => setFormData({ ...formData, title: e.target.value })}
          placeholder="Enter your paper title..."
          className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">Abstract *</label>
        <textarea
          value={formData.abstract}
          onChange={(e) => setFormData({ ...formData, abstract: e.target.value })}
          placeholder="Provide a brief summary of your research..."
          rows={6}
          className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">Keywords</label>
        <input
          type="text"
          value={formData.keywords}
          onChange={(e) => setFormData({ ...formData, keywords: e.target.value })}
          placeholder="Enter keywords separated by commas..."
          className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">DOI (Optional)</label>
        <input
          type="text"
          value={formData.doi}
          onChange={(e) => setFormData({ ...formData, doi: e.target.value })}
          placeholder="e.g., 10.5281/zenodo.1234567"
          className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
        <p className="text-xs text-gray-500 mt-1">
          Leave empty to generate a new DOI automatically
        </p>
      </div>
    </div>
  );

  const renderStep2 = () => (
    <div className="space-y-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-medium text-gray-900">Authors</h3>
        <button
          onClick={addAuthor}
          className="flex items-center text-sm text-blue-600 hover:text-blue-700"
        >
          <Plus className="h-4 w-4 mr-1" />
          Add Author
        </button>
      </div>

      {formData.authors.map((author, index) => (
        <div key={index} className="p-4 bg-gray-50 rounded-lg relative">
          {formData.authors.length > 1 && (
            <button
              onClick={() => removeAuthor(index)}
              className="absolute top-2 right-2 text-gray-400 hover:text-gray-600"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Name *</label>
              <input
                type="text"
                value={author.name}
                onChange={(e) => updateAuthor(index, 'name', e.target.value)}
                placeholder="Author name"
                className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Email *</label>
              <input
                type="email"
                value={author.email}
                onChange={(e) => updateAuthor(index, 'email', e.target.value)}
                placeholder="author@university.edu"
                className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Affiliation</label>
              <input
                type="text"
                value={author.affiliation}
                onChange={(e) => updateAuthor(index, 'affiliation', e.target.value)}
                placeholder="University or Institution"
                className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Public Key</label>
              <input
                type="text"
                value={author.pubkey}
                onChange={(e) => updateAuthor(index, 'pubkey', e.target.value)}
                placeholder="ECDSA public key (hex)"
                className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm font-mono focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
          </div>
        </div>
      ))}
    </div>
  );

  const renderStep3 = () => (
    <div className="space-y-6">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-4">Upload PDF *</label>
        <div className="border-2 border-dashed border-gray-300 rounded-xl p-8 text-center hover:border-blue-400 transition cursor-pointer">
          <input
            type="file"
            accept=".pdf"
            onChange={handleFileChange}
            className="hidden"
            id="pdf-upload"
          />
          <label htmlFor="pdf-upload" className="cursor-pointer">
            {selectedFile ? (
              <div className="flex flex-col items-center">
                <div className="bg-green-100 w-16 h-16 rounded-full flex items-center justify-center mb-4">
                  <CheckCircle className="h-8 w-8 text-green-600" />
                </div>
                <p className="text-gray-900 font-medium">{selectedFile.name}</p>
                <p className="text-gray-500 text-sm">{(selectedFile.size / 1024 / 1024).toFixed(2)} MB</p>
              </div>
            ) : (
              <div className="flex flex-col items-center">
                <div className="bg-gray-100 w-16 h-16 rounded-full flex items-center justify-center mb-4">
                  <Upload className="h-8 w-8 text-gray-400" />
                </div>
                <p className="text-gray-900 font-medium mb-1">Click to upload or drag and drop</p>
                <p className="text-gray-500 text-sm">PDF files only</p>
              </div>
            )}
          </label>
        </div>
      </div>

      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
        <h4 className="text-sm font-medium text-blue-800 mb-2">What happens next?</h4>
        <ul className="text-sm text-blue-700 space-y-1">
          <li>• Your paper will be uploaded to IPFS for permanent storage</li>
          <li>• A digital signature will be created for verification</li>
          <li>• The paper announcement will be broadcast to the P2P network</li>
          <li>• Other nodes will index and replicate your paper metadata</li>
        </ul>
      </div>
    </div>
  );

  const renderStep4 = () => (
    <div className="text-center py-8">
      {submitResult?.success ? (
        <>
          <div className="bg-green-100 w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-6">
            <CheckCircle className="h-10 w-10 text-green-600" />
          </div>
          <h3 className="text-2xl font-bold text-gray-900 mb-2">Paper Submitted Successfully!</h3>
          <p className="text-gray-600 mb-8">
            Your paper has been published to the decentralized network.
          </p>

          <div className="bg-gray-50 rounded-lg p-6 max-w-md mx-auto text-left space-y-4">
            <div>
              <div className="text-xs text-gray-500 mb-1">DOI</div>
              <div className="font-mono text-sm text-gray-900">{submitResult.doi}</div>
            </div>
            <div>
              <div className="text-xs text-gray-500 mb-1">PDF CID (IPFS)</div>
              <div className="font-mono text-sm text-gray-900 break-all">{submitResult.pdfCid}</div>
            </div>
          </div>

          <div className="mt-8 space-x-4">
            <Link
              href={`/paper/${encodeURIComponent(submitResult.doi || '')}`}
              className="inline-flex items-center bg-blue-600 text-white px-6 py-3 rounded-lg hover:bg-blue-700 transition"
            >
              <FileText className="h-5 w-5 mr-2" />
              View Paper
            </Link>
            <Link
              href="/"
              className="inline-flex items-center border border-gray-300 text-gray-700 px-6 py-3 rounded-lg hover:bg-gray-50 transition"
            >
              Back to Home
            </Link>
          </div>
        </>
      ) : (
        <>
          <div className="bg-red-100 w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-6">
            <AlertCircle className="h-10 w-10 text-red-600" />
          </div>
          <h3 className="text-2xl font-bold text-gray-900 mb-2">Submission Failed</h3>
          <p className="text-gray-600 mb-4">{submitResult?.error}</p>
          <button
            onClick={() => setStep(3)}
            className="inline-flex items-center bg-blue-600 text-white px-6 py-3 rounded-lg hover:bg-blue-700 transition"
          >
            Try Again
          </button>
        </>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-gray-50">
      <Head>
        <title>Submit Paper - Academia P2P</title>
      </Head>

      <header className="bg-white shadow-sm border-b border-gray-100">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center space-x-4">
            <Link href="/" className="text-gray-500 hover:text-gray-700">
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div className="flex items-center space-x-3">
              <div className="bg-gradient-to-br from-blue-600 to-purple-600 p-2 rounded-lg">
                <BookOpen className="h-6 w-6 text-white" />
              </div>
              <h1 className="text-xl font-semibold text-gray-900">Submit Paper</h1>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {step < 4 && (
          <div className="mb-8">
            <div className="flex items-center justify-between">
              {['Paper Details', 'Authors', 'Upload & Sign'].map((name, index) => (
                <div key={name} className="flex items-center">
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center font-medium ${
                      step > index + 1
                        ? 'bg-green-600 text-white'
                        : step === index + 1
                        ? 'bg-blue-600 text-white'
                        : 'bg-gray-200 text-gray-500'
                    }`}
                  >
                    {step > index + 1 ? <CheckCircle className="h-5 w-5" /> : index + 1}
                  </div>
                  <span
                    className={`ml-2 text-sm font-medium ${
                      step >= index + 1 ? 'text-gray-900' : 'text-gray-400'
                    }`}
                  >
                    {name}
                  </span>
                  {index < 2 && <div className="w-16 md:w-32 h-0.5 bg-gray-200 mx-4" />}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-8">
          {step === 1 && renderStep1()}
          {step === 2 && renderStep2()}
          {step === 3 && renderStep3()}
          {step === 4 && renderStep4()}

          {step < 4 && (
            <div className="flex justify-between mt-8 pt-6 border-t border-gray-100">
              <button
                onClick={() => setStep((s) => Math.max(1, s - 1))}
                disabled={step === 1}
                className="px-6 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Back
              </button>
              {step < 3 ? (
                <button
                  onClick={() => setStep((s) => s + 1)}
                  className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition"
                >
                  Continue
                </button>
              ) : (
                <button
                  onClick={handleSubmit}
                  disabled={isSubmitting}
                  className="flex items-center px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Key className="h-4 w-4 mr-2" />
                  {isSubmitting ? 'Submitting...' : 'Sign & Submit'}
                </button>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
