// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import Avatar from './Avatar';

afterEach(() => {
  cleanup();
});

describe('Avatar component', () => {
  it('keeps a deterministic src across re-renders when user has no updatedAt or cacheBust', () => {
    const user = { _id: 'user-stable-1', name: 'Sai Vinay', avatar: 'photo' };
    const { rerender } = render(<Avatar user={user} size="sm" />);

    const img1 = screen.getByRole('img', { name: 'Sai Vinay' });
    const firstSrc = img1.getAttribute('src');
    expect(firstSrc).toMatch(/\/api\/profile\/avatar\/user-stable-1$/);
    expect(firstSrc).not.toContain('?t=');

    rerender(<Avatar user={{ ...user }} size="sm" />);
    const img2 = screen.getByRole('img', { name: 'Sai Vinay' });
    expect(img2.getAttribute('src')).toBe(firstSrc);
  });

  it('does not repeatedly re-request a failed avatar URL across re-renders or sibling mounts', () => {
    const user = { _id: 'user-fail-1', name: 'Deepak Sharma', avatar: 'photo' };
    const { rerender } = render(<Avatar user={user} size="sm" />);

    const img = screen.getByRole('img', { name: 'Deepak Sharma' });
    fireEvent.error(img);

    // Falls back to initials
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('DS')).toBeTruthy();

    // Re-rendering or mounting another Avatar for the same user stays on initials
    rerender(<Avatar user={{ ...user }} size="sm" />);
    expect(screen.queryByRole('img')).toBeNull();

    render(<Avatar user={user} size="md" />);
    expect(screen.queryByRole('img')).toBeNull();

    // Explicit cacheBust (after new photo upload) retries with new versioned URL
    rerender(<Avatar user={user} size="sm" cacheBust={999999} />);
    const retriedImg = screen.getByRole('img', { name: 'Deepak Sharma' });
    expect(retriedImg.getAttribute('src')).toContain('?t=999999');
  });
});
