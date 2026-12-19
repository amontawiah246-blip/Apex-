import React, { useEffect, useState } from 'react';
import { getImage } from '../../utils/imageStore';

/** Renders a screenshot from the image store; shows nothing until it loads. */
export const StoredImage: React.FC<{ id?: string; alt: string; className?: string; onClick?: () => void }> = ({ id, alt, className, onClick }) => {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let dead = false;
    setSrc(null);
    if (id) getImage(id).then((v) => !dead && setSrc(v));
    return () => { dead = true; };
  }, [id]);
  if (!id) return null;
  if (!src) return <div className={`${className || ''} animate-pulse bg-fill`} style={{ minHeight: 140 }} />;
  return <img src={src} alt={alt} onClick={onClick} className={className} />;
};
