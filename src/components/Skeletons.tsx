export function TableRowSkeleton({ rows = 6, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <tr key={rowIdx} className="border-b border-slate-200 h-11">
          {Array.from({ length: cols }).map((__, colIdx) => (
            <td key={colIdx} className="px-4 py-2.5">
              <div className="h-3.5 bg-slate-200 rounded animate-pulse w-4/5" />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function CandidateCardSkeletonGrid({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="aspect-[4/3] bg-slate-200 animate-pulse" />
          <div className="p-4 space-y-3">
            <div className="h-4 bg-slate-200 rounded animate-pulse w-2/3" />
            <div className="h-3 bg-slate-200 rounded animate-pulse w-1/2" />
            <div className="h-3 bg-slate-200 rounded animate-pulse w-5/6" />
            <div className="pt-2 border-t border-slate-100 flex justify-between items-center">
              <div className="h-3 bg-slate-200 rounded animate-pulse w-1/3" />
              <div className="h-8 bg-slate-200 rounded animate-pulse w-28" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
