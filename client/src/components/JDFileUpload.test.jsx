// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import JDFileUpload, { buildJobPayload } from './JDFileUpload';

afterEach(() => {
  cleanup();
});

describe('JDFileUpload component & buildJobPayload', () => {
  it('renders filename preview, allows replacing and removing attached file', () => {
    const onSelect = vi.fn();
    const onRemove = vi.fn();
    const pdf = new File(['%PDF-1.4 content'], 'Role_JD.pdf', { type: 'application/pdf' });

    const { rerender } = render(
      <JDFileUpload file={null} onSelectFile={onSelect} onRemoveFile={onRemove} />
    );
    expect(screen.getByText(/Attach JD File/i)).toBeTruthy();

    rerender(
      <JDFileUpload file={pdf} onSelectFile={onSelect} onRemoveFile={onRemove} />
    );
    expect(screen.getByText('Role_JD.pdf')).toBeTruthy();
    expect(screen.getByText(/Replace/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Remove JD attachment/i }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('rejects unsupported file extensions and accepts valid docx files', () => {
    const onSelect = vi.fn();
    const onRemove = vi.fn();
    const { container } = render(
      <JDFileUpload file={null} onSelectFile={onSelect} onRemoveFile={onRemove} />
    );
    const input = container.querySelector('input[type="file"]');

    const badFile = new File(['hello'], 'bad.txt', { type: 'text/plain' });
    fireEvent.change(input, { target: { files: [badFile] } });
    expect(onSelect).not.toHaveBeenCalled();

    const docxFile = new File(['docx-bytes'], 'JD_2026.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    fireEvent.change(input, { target: { files: [docxFile] } });
    expect(onSelect).toHaveBeenCalledWith(docxFile);
  });

  it('builds plain object when no file is attached and FormData when file is attached', () => {
    const data = { title: 'SDE', requiredSkills: ['React', 'Node'] };
    expect(buildJobPayload(data, null)).toBe(data);

    const pdf = new File(['pdf'], 'jd.pdf', { type: 'application/pdf' });
    const fd = buildJobPayload(data, pdf);
    expect(fd).toBeInstanceOf(FormData);
    expect(fd.get('title')).toBe('SDE');
    expect(fd.get('requiredSkills')).toBe('["React","Node"]');
    expect(fd.get('jdFile')).toBe(pdf);
  });
});
