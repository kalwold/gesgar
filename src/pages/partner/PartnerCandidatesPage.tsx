import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Film, Search, SlidersHorizontal } from 'lucide-react';
import { partnerApi } from '../../api/services';
import { PartnerAgencyLogo } from '../../components/PartnerAgencyLogo';
import { PresignedImage } from '../../components/PresignedImage';
import { CandidateCardSkeletonGrid } from '../../components/Skeletons';
import { useAuth } from '../../auth/AuthContext';

export function PartnerCandidatesPage() {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [jobCategory, setJobCategory] = useState('');
  const [minAge, setMinAge] = useState<string>('');
  const [maxAge, setMaxAge] = useState<string>('');
  const [minExperience, setMinExperience] = useState<string>('');
  const [language, setLanguage] = useState('');
  const [education, setEducation] = useState('');
  const [hasVideo, setHasVideo] = useState(false);

  const { data: candidates, isLoading, isError, refetch } = useQuery({
    queryKey: [
      'partner-available-candidates',
      { search, jobCategory, minAge, maxAge, minExperience, language, education, hasVideo },
    ],
    queryFn: () =>
      partnerApi.listAvailablePool({
        search: search || undefined,
        jobCategory: jobCategory || undefined,
        minAge: minAge ? Number(minAge) : undefined,
        maxAge: maxAge ? Number(maxAge) : undefined,
        minExperience: minExperience ? Number(minExperience) : undefined,
        language: language || undefined,
        education: education || undefined,
        hasVideo: hasVideo || undefined,
      }),
  });

  const resetFilters = () => {
    setSearch('');
    setJobCategory('');
    setMinAge('');
    setMaxAge('');
    setMinExperience('');
    setLanguage('');
    setEducation('');
    setHasVideo(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Available Candidates Pool
          </h1>
          <p className="text-sm text-slate-500 mt-1 flex flex-wrap items-center gap-1.5">
            <span>Exclusively pre-screened, document-verified candidates currently unreserved for</span>
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
              <PartnerAgencyLogo
                agencyId={user?.agencyId}
                name={user?.agencyName}
                logoUrl={user?.agencyLogoUrl}
                size="xs"
              />
              <span>{user?.agencyName}</span>
            </span>
          </p>
        </div>

        <div className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
          {candidates ? `${candidates.length} available now` : 'Loading pool...'}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Filter Sidebar */}
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-lg p-4 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              <SlidersHorizontal className="w-3.5 h-3.5 text-brand-700" />
              Candidate Filters
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs text-brand-700 hover:underline font-medium"
            >
              Reset
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Search</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Role, skill, or name..."
                className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Job Role / Category
            </label>
            <select
              value={jobCategory}
              onChange={(e) => setJobCategory(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="">All Categories</option>
              <option value="Live-In Housemaid">Live-In Housemaid</option>
              <option value="General Housekeeping">General Housekeeping</option>
              <option value="Housekeeper & Childcare">Housekeeper &amp; Childcare</option>
              <option value="Housekeeper & Elderly Care">Housekeeper &amp; Elderly Care</option>
              <option value="Villa & Estate Housekeeping">Villa &amp; Estate Housekeeping</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Age Range</label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                placeholder="Min"
                value={minAge}
                onChange={(e) => setMinAge(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono"
              />
              <input
                type="number"
                placeholder="Max"
                value={maxAge}
                onChange={(e) => setMaxAge(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Min Experience (Years)
            </label>
            <input
              type="number"
              min={0}
              placeholder="e.g. 3"
              value={minExperience}
              onChange={(e) => setMinExperience(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Language</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="">Any Language</option>
              <option value="English">English</option>
              <option value="Arabic">Arabic</option>
              <option value="Tagalog">Tagalog</option>
              <option value="Mandarin">Mandarin</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Education</label>
            <select
              value={education}
              onChange={(e) => setEducation(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="">Any Education</option>
              <option value="Bachelor">Bachelor&apos;s Degree</option>
              <option value="Diploma">Technical / Vocational Diploma</option>
              <option value="Secondary">Secondary Certificate</option>
            </select>
          </div>

          <div className="pt-2 border-t border-slate-100">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={hasVideo}
                onChange={(e) => setHasVideo(e.target.checked)}
                className="rounded border-slate-300 text-brand-700 focus:ring-brand-500"
              />
              Has Intro / Housekeeping Skill Video
            </label>
          </div>
        </aside>

        {/* Candidate Grid */}
        <section className="lg:col-span-9">
          {isLoading ? (
            <CandidateCardSkeletonGrid count={6} />
          ) : isError ? (
            <div className="bg-white border border-red-200 rounded-lg p-8 text-center space-y-3">
              <p className="text-sm font-medium text-slate-900">
                Could not fetch available candidates pool.
              </p>
              <button
                type="button"
                onClick={() => void refetch()}
                className="px-4 py-2 text-xs font-medium text-white bg-brand-700 hover:bg-brand-800 rounded-md"
              >
                Retry
              </button>
            </div>
          ) : !candidates || candidates.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-12 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-900">
                No available candidates match your current filters
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Only unreserved candidates with verified compliance documents appear in this pool.
                Try broadening your filter criteria.
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="px-4 py-2 text-xs font-medium text-brand-800 bg-brand-50 border border-brand-200 rounded-md"
              >
                Clear All Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {candidates.map((candidate) => (
                <article
                  key={candidate.id}
                  className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col justify-between hover:border-slate-300 transition-colors"
                >
                  <div>
                    <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                      <PresignedImage
                        documentId={candidate.photoDocumentId}
                        alt={candidate.fullName}
                        fallbackLabel="Candidate Portrait"
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-slate-950/80 via-slate-950/35 to-transparent flex items-end justify-between p-3">
                        <span className="text-xs font-mono text-white/90 tabular-nums">
                          {candidate.referenceCode}
                        </span>
                        {candidate.hasVideo && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-white bg-slate-900/75 px-2 py-0.5 rounded">
                            <Film className="w-3 h-3" />
                            Intro Video
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="p-4 space-y-2.5">
                      <div>
                        <h2 className="text-base font-semibold text-slate-900 leading-snug">
                          {candidate.fullName}
                        </h2>
                        <p className="text-xs font-medium text-brand-800 mt-0.5">
                          {candidate.jobTitle}
                        </p>
                      </div>

                      <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-mono tabular-nums">{candidate.age} yrs</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {candidate.experienceYears} yrs exp
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{candidate.nationality}</span>
                      </div>

                      <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                        {candidate.skills.slice(0, 4).join(' · ')}
                      </p>

                      <p className="text-xs text-slate-500">
                        Languages:{' '}
                        <span className="text-slate-700">
                          {candidate.languages
                            .map((l) => `${l.language} (${l.proficiency.toLowerCase()})`)
                            .join(', ')}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between gap-2">
                    <span className="text-xs font-mono tabular-nums text-slate-700 font-medium">
                      {candidate.monthlySalary}/mo
                    </span>
                    <Link
                      to={`/partner/candidates/${candidate.id}`}
                      className="px-3.5 py-2 text-xs font-medium text-white bg-brand-700 hover:bg-brand-800 rounded-md transition-colors whitespace-nowrap"
                    >
                      View Profile &amp; Video
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
