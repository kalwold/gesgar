import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { User } from 'lucide-react';
import { documentsApi } from '../api/services';

interface PresignedImageProps {
  documentId?: string | null;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export function PresignedImage({ documentId, alt, className = '', fallbackLabel }: PresignedImageProps) {
  const [imgError, setImgError] = useState(false);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['presigned-url', documentId],
    queryFn: () => documentsApi.getPresignedViewUrl(documentId!, { ttlSeconds: 120 }),
    enabled: Boolean(documentId),
    staleTime: 90_000,
    gcTime: 110_000,
    retry: 1,
  });

  useEffect(() => {
    setImgError(false);
  }, [data?.url]);

  if (!documentId || isError || imgError) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-slate-100 text-slate-400 border border-slate-200 ${className}`}
      >
        <User className="w-8 h-8 mb-1 text-slate-400" />
        {fallbackLabel && <span className="text-[11px] font-medium text-slate-500">{fallbackLabel}</span>}
      </div>
    );
  }

  if (isLoading || !data?.url) {
    return <div className={`bg-slate-200 animate-pulse ${className}`} />;
  }

  return (
    <img
      src={data.url}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => {
        setImgError(true);
        void refetch();
      }}
      className={className}
    />
  );
}
