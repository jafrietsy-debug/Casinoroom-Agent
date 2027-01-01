import { Fragment, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Bot,
  Check,
  CheckCheck,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  MoreVertical,
  Pencil,
  Pin,
  PinOff,
  Trash2,
  X,
} from 'lucide-react';
import { ChatMessageRecord, SenderRole } from '../types';
import { formatFileSize, resolveAttachmentDataUrl } from '../services/attachmentService';

interface MessageBubbleProps {
  message: ChatMessageRecord;
  viewerRole: SenderRole;
  counterpartyLastReadAt: Date | null;
  onTogglePin?: (message: ChatMessageRecord) => void;
  pinUpdating?: boolean;
  onEditMessage?: (message: ChatMessageRecord, newText: string) => Promise<void> | void;
  onRequestDeleteMessage?: (message: ChatMessageRecord) => void;
  adminSenderName?: string;
}

const URL_SPLIT_REGEX = /(https?:\/\/[^\s<>"']+)/gi;
const BOLD_SPLIT_REGEX = /(\*\*[^\n]+?\*\*)/g;

export function extractSafeUrls(text: string): string[] {
  const matches = text.match(URL_SPLIT_REGEX) || [];
  const valid: string[] = [];
  for (const raw of matches) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        valid.push(parsed.toString());
      }
    } catch {
      // ignore invalid URLs
    }
  }
  return Array.from(new Set(valid));
}

function renderLinks(text: string, keyPrefix: string) {
  const parts = text.split(URL_SPLIT_REGEX);
  return parts.map((part, i) => {
    if (/^https?:\/\/[^\s<>"']+$/i.test(part)) {
      try {
        const parsed = new URL(part);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          return (
            <a
              key={`${keyPrefix}-${i}`}
              href={parsed.toString()}
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-[#FFD24A]/80 hover:text-[#FFD24A] break-all font-semibold"
            >
              {part}
            </a>
          );
        }
      } catch {
        return <Fragment key={`${keyPrefix}-${i}`}>{part}</Fragment>;
      }
    }
    return <Fragment key={`${keyPrefix}-${i}`}>{part}</Fragment>;
  });
}

export function renderFormattedText(text: string, allowBold = false) {
  if (!allowBold) {
    return renderLinks(text, 'plain');
  }
  const segments = text.split(BOLD_SPLIT_REGEX);
  return segments.map((segment, i) => {
    if (segment.length > 4 && segment.startsWith('**') && segment.endsWith('**')) {
      const inner = segment.slice(2, -2);
      if (inner.trim().length > 0) {
        return (
          <strong key={`b-${i}`} className="font-bold">
            {renderLinks(inner, `b-${i}`)}
          </strong>
        );
      }
    }
    return <Fragment key={`t-${i}`}>{renderLinks(segment, `t-${i}`)}</Fragment>;
  });
}

export function formatMessageTime(date: Date | null): string {
  if (!date) return 'Sending...';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function MessageBubble({
  message,
  viewerRole,
  counterpartyLastReadAt,
  onTogglePin,
  pinUpdating = false,
  onEditMessage,
  onRequestDeleteMessage,
  adminSenderName,
}: MessageBubbleProps) {
  const isOwn = message.sender === viewerRole;
  const hasAttachment = Boolean(message.attachmentId || message.attachmentUrl);
  const isImage = message.attachmentMime.startsWith('image/');
  const canEdit = Boolean(onEditMessage && message.createdAt && message.sender === viewerRole);
  const canDelete = Boolean(
    onRequestDeleteMessage &&
      message.createdAt &&
      (viewerRole === 'admin' || message.sender === 'player'),
  );
  const hasAnyAction = Boolean(onTogglePin || canEdit || canDelete);

  const [resolvedUrl, setResolvedUrl] = useState<string | null>(
    message.attachmentUrl || null,
  );
  const [loadingAttachment, setLoadingAttachment] = useState(
    Boolean(hasAttachment && !message.attachmentUrl),
  );
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState(message.text);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!editing) {
      setDraftText(message.text);
    }
  }, [message.text, editing]);

  const handleSaveEdit = async () => {
    if (!onEditMessage || savingEdit) return;
    const trimmed = draftText.trim();
    if (!trimmed && !hasAttachment) {
      setEditError('Message text cannot be empty.');
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    try {
      await onEditMessage(message, trimmed);
      setEditing(false);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to update message.');
    } finally {
      setSavingEdit(false);
    }
  };

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  useEffect(() => {
    let active = true;
    if (!hasAttachment) return;
    if (message.attachmentUrl) {
      setResolvedUrl(message.attachmentUrl);
      setLoadingAttachment(false);
      return;
    }
    setLoadingAttachment(true);
    resolveAttachmentDataUrl(message.attachmentId, message.attachmentUrl).then((url) => {
      if (!active) return;
      setResolvedUrl(url);
      setLoadingAttachment(false);
    });
    return () => {
      active = false;
    };
  }, [hasAttachment, message.attachmentId, message.attachmentUrl]);

  const detectedLinks = message.text ? extractSafeUrls(message.text) : [];
  const isRead =
    isOwn &&
    Boolean(message.createdAt && counterpartyLastReadAt && counterpartyLastReadAt >= message.createdAt);

  return (
    <motion.div
      data-message-id={message.id}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'} gap-1 group/msg`}
    >
      {viewerRole === 'admin' &&
        message.sender === 'admin' &&
        message.platformContext !== 'MILON AI Assistant' &&
        adminSenderName && (
          <span className="text-[11px] font-semibold text-[#C4B5FD] px-1">
            Replied by: {adminSenderName}
          </span>
        )}
      {message.platformContext &&
        (message.platformContext === 'MILON AI Assistant' ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#FFD24A] px-1">
            <Bot className="w-3.5 h-3.5" aria-hidden="true" />
            <span>AI Agent</span>
          </span>
        ) : (
          <span className="text-[11px] text-[#C4C0D8] px-1">
            Platform: {message.platformContext}
          </span>
        ))}

      <div
        className={`max-w-[85%] sm:max-w-[78%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed space-y-2 ${
          isOwn
            ? 'bg-gradient-to-br from-[#6D28D9] via-[#9333EA] to-[#DB2777] border border-[#F472B6]/45 text-white rounded-br-md shadow-[0_8px_24px_rgba(147,51,234,0.28)]'
            : 'bg-[#141124] border border-[#FFD24A]/30 text-[#F4F2FA] rounded-bl-md'
        } ${message.isPinned ? 'ring-1 ring-[#FFD24A]/55' : ''}`}
      >
        {/* Image Attachment Preview */}
        {hasAttachment && isImage && (
          <div className="rounded-xl overflow-hidden bg-[#07080E] border border-white/10">
            {loadingAttachment ? (
              <div className="w-56 h-36 flex items-center justify-center text-xs text-[#8C8FA3]">
                <ImageIcon className="w-4 h-4 mr-2" />
                <span>Loading image...</span>
              </div>
            ) : resolvedUrl ? (
              <div className="relative group">
                <img
                  src={resolvedUrl}
                  alt={message.attachmentName || 'Uploaded image'}
                  referrerPolicy="no-referrer"
                  onClick={() => setLightboxOpen(true)}
                  className="max-h-60 w-full object-cover cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  aria-label="Expand image"
                  className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/70 text-white opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="p-3 text-xs text-[#A6A8B8]">Image unavailable</div>
            )}
          </div>
        )}

        {/* Document / Non-image File Attachment */}
        {hasAttachment && !isImage && (
          <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-black/30 border border-white/10">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-[#E5B84B]/15 text-[#F5D06B] flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white truncate">
                  {message.attachmentName || 'Document'}
                </p>
                <p className="text-[11px] font-mono text-[#8C8FA3]">
                  {formatFileSize(message.attachmentSize)}
                </p>
              </div>
            </div>
            {resolvedUrl && (
              <a
                href={resolvedUrl}
                download={message.attachmentName || 'file'}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white shrink-0 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Save</span>
              </a>
            )}
          </div>
        )}

        {/* Text Body / Inline Editor */}
        {editing ? (
          <div className="space-y-2 min-w-[210px] sm:min-w-[260px]">
            <textarea
              rows={2}
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSaveEdit();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setEditing(false);
                  setDraftText(message.text);
                  setEditError(null);
                }
              }}
              placeholder="Edit message..."
              className="w-full resize-none rounded-xl bg-black/45 border border-white/25 px-3 py-2 text-sm text-white placeholder-white/50 focus:outline-none focus:border-[#FFD24A]"
              autoFocus
            />
            {editError && <p className="text-[11px] text-[#FCA5A5]">{editError}</p>}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => {
                  setEditing(false);
                  setDraftText(message.text);
                  setEditError(null);
                }}
                className="px-2.5 py-1 rounded-lg bg-black/35 hover:bg-black/55 text-[11px] font-semibold text-white/85 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingEdit}
                onClick={handleSaveEdit}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FFD24A] hover:bg-[#FFE074] text-[#05040A] text-[11px] font-bold disabled:opacity-50 cursor-pointer"
              >
                {savingEdit && <Loader2 className="w-3 h-3 animate-spin" />}
                <span>Save</span>
              </button>
            </div>
          </div>
        ) : (
          message.text && (
            <p className="whitespace-pre-wrap break-words">
              {renderFormattedText(message.text, message.sender === 'admin')}
            </p>
          )
        )}

        {/* Link Preview Card for first safe URL */}
        {detectedLinks.length > 0 && (
          <a
            href={detectedLinks[0]}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-black/35 border border-white/10 hover:border-[#E5B84B]/50 transition-colors group"
          >
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#F5D06B] truncate">
                {new URL(detectedLinks[0]).hostname}
              </p>
              <p className="text-[11px] text-[#9B9EB2] truncate">{detectedLinks[0]}</p>
            </div>
            <ExternalLink className="w-3.5 h-3.5 text-[#A6A8B8] group-hover:text-white shrink-0" />
          </a>
        )}
      </div>

      {/* Timestamp, Delivery Status & Message Actions Menu */}
      <div className="flex items-center gap-1.5 px-1 text-[11px] font-mono text-[#7C7F94] relative">
        {message.isPinned && (
          <span className="inline-flex items-center gap-1 text-[#FFD24A] font-sans font-semibold text-[10px]">
            <Pin className="w-3 h-3" />
            <span>Pinned</span>
          </span>
        )}
        <span>{formatMessageTime(message.createdAt)}</span>
        {message.isEdited && (
          <span className="text-[10px] font-sans italic text-[#A5A0BD]">(Edited)</span>
        )}
        {isOwn && (
          <span className="inline-flex items-center gap-0.5 text-[#E5B84B]">
            {isRead ? (
              <>
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Read</span>
              </>
            ) : message.createdAt ? (
              <>
                <CheckCheck className="w-3.5 h-3.5 text-[#8C8FA3]" />
                <span className="text-[#8C8FA3]">Delivered</span>
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5 text-[#8C8FA3]" />
                <span className="text-[#8C8FA3]">Sending</span>
              </>
            )}
          </span>
        )}

        {hasAnyAction && message.createdAt && (
          <div ref={menuRef} className="relative inline-flex items-center">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Message actions"
              title="Message actions"
              className="p-1 rounded-md text-[#8C8FA3] hover:text-[#FFD24A] hover:bg-white/8 transition-colors cursor-pointer"
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </button>

            {menuOpen && (
              <div
                className={`absolute bottom-full mb-1 z-30 min-w-[162px] rounded-xl bg-[#0F0C1D] border border-[#FFD24A]/35 shadow-[0_12px_32px_rgba(0,0,0,0.85)] p-1 font-sans space-y-0.5 ${
                  isOwn ? 'right-0' : 'left-0'
                }`}
              >
                {onTogglePin && (
                  <button
                    type="button"
                    disabled={pinUpdating}
                    onClick={() => {
                      setMenuOpen(false);
                      onTogglePin(message);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#F4F2FA] hover:bg-[#FFD24A]/15 hover:text-[#FFD24A] disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {message.isPinned ? (
                      <>
                        <PinOff className="w-3.5 h-3.5 text-[#FFD24A]" />
                        <span>Unpin Message</span>
                      </>
                    ) : (
                      <>
                        <Pin className="w-3.5 h-3.5 text-[#FFD24A]" />
                        <span>Pin Message</span>
                      </>
                    )}
                  </button>
                )}

                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setDraftText(message.text);
                      setEditError(null);
                      setEditing(true);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#F4F2FA] hover:bg-[#FFD24A]/15 hover:text-[#FFD24A] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[#FFD24A]" />
                    <span>Edit Message</span>
                  </button>
                )}

                {canDelete && onRequestDeleteMessage && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onRequestDeleteMessage(message);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#FCA5A5] hover:bg-[#EF4444]/15 hover:text-[#F87171] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{viewerRole === 'admin' ? 'Delete for Everyone' : 'Delete Message'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Image Lightbox */}
      {lightboxOpen && resolvedUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => setLightboxOpen(false)}
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            aria-label="Close image preview"
            className="absolute top-5 right-5 p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={resolvedUrl}
            alt={message.attachmentName || 'Image preview'}
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88vh] rounded-xl object-contain"
          />
        </div>
      )}
    </motion.div>
  );
}
