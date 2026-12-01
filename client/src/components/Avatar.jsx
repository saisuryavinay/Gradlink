import { useState, useEffect } from 'react';
import { getAvatarColor, getInitials } from '../utils/helpers';
import { profileApi } from '../services/api';

// Track failed avatar URLs briefly so re-renders or sibling <Avatar> instances
// do not repeatedly hit the backend for a broken/404 image.
const FAILED_RETRY_COOLDOWN_MS = 60 * 1000;
const failedSrcCache = new Map();

function isRecentlyFailed(url) {
  if (!url) return false;
  const failedAt = failedSrcCache.get(url);
  if (!failedAt) return false;
  if (Date.now() - failedAt > FAILED_RETRY_COOLDOWN_MS) {
    failedSrcCache.delete(url);
    return false;
  }
  return true;
}

/**
 * Avatar component.
 *
 * Shows a user's profile photo when user.avatar === 'photo' and user._id is set.
 * Falls back to a colored initials badge for all other avatar values.
 *
 * Props:
 *   user       — the user object (needs .name, .avatar, ._id)
 *   size       — 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl'
 *   className  — extra CSS classes
 *   photoUrl   — override URL (e.g. a local blob URL after upload for instant display).
 *                When provided and truthy, it is used as-is (no cache-busting needed).
 *   cacheBust  — number/string appended as ?t=<value> to the backend URL to bypass
 *                the browser's HTTP cache after a re-upload. Pass Date.now() after upload.
 */
export default function Avatar({ user, size = 'md', className = '', photoUrl, cacheBust }) {
  const sizes = {
    xs:    'h-6 w-6 text-xs',
    sm:    'h-8 w-8 text-xs',
    md:    'h-10 w-10 text-sm',
    lg:    'h-12 w-12 text-base',
    xl:    'h-16 w-16 text-xl',
    '2xl': 'h-24 w-24 text-3xl',
  };

  const sizeClass = sizes[size] || sizes.md;
  const initials = getInitials(user?.name);
  const colorClass = getAvatarColor(user?.name);

  // Build a deterministic, stable backend URL across renders.
  // Never call Date.now() during render: only append a version query parameter
  // when a stable version token (cacheBust, avatarFileId, or updatedAt) exists.
  const version = cacheBust || user?.avatarFileId || user?.updatedAt || null;
  const baseUrl =
    user?.avatar === 'photo' && user?._id
      ? profileApi.getAvatarUrl(user._id)
      : null;
  const backendUrl = baseUrl
    ? (version ? `${baseUrl}?t=${encodeURIComponent(version)}` : baseUrl)
    : null;

  // Final src: prefer the local blob URL (instant display, no network), then the backend URL.
  const src = photoUrl || backendUrl;

  const [imgError, setImgError] = useState(() => isRecentlyFailed(src));

  // Reset imgError only when src actually changes to a URL that hasn't recently failed.
  useEffect(() => {
    setImgError(isRecentlyFailed(src));
  }, [src]);

  const handleError = () => {
    if (src && !photoUrl) {
      if (failedSrcCache.size >= 200) {
        const oldestKey = failedSrcCache.keys().next().value;
        failedSrcCache.delete(oldestKey);
      }
      failedSrcCache.set(src, Date.now());
    }
    setImgError(true);
  };

  const hasPhoto = !!src && !imgError;

  if (hasPhoto) {
    return (
      <img
        src={src}
        alt={user?.name || 'Profile photo'}
        onError={handleError}
        className={`${sizeClass} rounded-full object-cover flex-shrink-0 select-none ${className}`}
        title={user?.name}
      />
    );
  }

  // Initials fallback
  return (
    <div
      className={`${sizeClass} ${colorClass} rounded-full flex items-center justify-center text-white font-semibold flex-shrink-0 select-none ${className}`}
      title={user?.name}
    >
      {initials}
    </div>
  );
}
