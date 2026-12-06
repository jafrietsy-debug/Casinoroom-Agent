import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Pin,
  PinOff,
} from 'lucide-react';
import { ChatMessageRecord, SenderRole } from '../types';
import { extractSafeUrls } from './MessageBubble';

interface PinnedMessagesBarProps {
  pinnedMessages: ChatMessageRecord[];
  viewerRole: SenderRole;
  playerLabel?: string;
  unpinningId?: string | null;
  onUnpin: (message: ChatMessageRecord) => void;
  onJumpToMessage?: (messageId: string) => void;
}

function getSenderLabel(
  sender: SenderRole,
  viewerRole: SenderRole,
  playerLabel?: string,
): string {
  if (sender === 'admin') {
    return viewerRole === 'admin' ? 'You (MILON Admin)' : 'MILON Support';
  }
  return viewerRole === 'player' ? 'You' : playerLabel || 'Player';
}

function getPinnedPreviewText(msg: ChatMessageRecord): string {
  if (msg.text.trim()) return msg.text.trim();
  if (msg.attachmentMime.startsWith('image/')) {
    return `Image: ${msg.attachmentName || 'Screenshot'}`;
  }
  if (msg.attachmentName) {
    return `File: ${msg.attachmentName}`;
  }
  return 'Pinned message';
}

export function PinnedMessagesBar({
  pinnedMessages,
  viewerRole,
  playerLabel,
  unpinningId,
  onUnpin,
  onJumpToMessage,
}: PinnedMessagesBarProps) {
  const [expanded, setExpanded] = useState(false);

  if (pinnedMessages.length === 0) return null;

  const latest = pinnedMessages[0];
  const latestUrls = latest.text ? extractSafeUrls(latest.text) : [];
  const latestDirectLink =
    latestUrls[0] ||
    (latest.attachmentUrl && /^https?:\/\//i.test(latest.attachmentUrl)
      ? latest.attachmentUrl
      : '');
  const hasMultiple = pinnedMessages.length > 1;

  return (
    <div
      data-pinned-bar="true"
      className="bg-[#120D22]/95 border-b border-[#FFD24A]/30 shrink-0"
    >
      {/* Compact Primary Pinned Row */}
      <div className="px-3.5 sm:px-4 py-2 flex items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={() => {
            if (hasMultiple && !expanded) {
              setExpanded(true);
            } else {
              onJumpToMessage?.(latest.id);
            }
          }}
          className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
        >
          <span className="w-6 h-6 rounded-lg bg-[#FFD24A]/15 border border-[#FFD24A]/40 text-[#FFD24A] flex items-center justify-center shrink-0">
            <Pin className="w-3.5 h-3.5" />
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#FFD24A]">
              <span>
                {pinnedMessages.length === 1
                  ? 'Pinned Message'
                  : `Pinned (${pinnedMessages.length})`}
              </span>
              <span className="text-[#7C7796]">&middot;</span>
              <span className="text-[#C4C0D8] truncate normal-case tracking-normal">
                {getSenderLabel(latest.sender, viewerRole, playerLabel)}
              </span>
            </div>
            <p className="text-xs text-[#F4F2FA] truncate group-hover:text-[#FFD24A] transition-colors">
              {getPinnedPreviewText(latest)}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {latestDirectLink && (
            <a
              href={latestDirectLink}
              target="_blank"
              rel="noopener noreferrer"
              title="Open pinned link"
              aria-label="Open pinned link"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#FFD24A]/15 hover:bg-[#FFD24A]/25 border border-[#FFD24A]/35 text-[11px] font-semibold text-[#FFD24A] transition-colors"
            >
              <ExternalLink className="w-3 h-3" />
              <span className="hidden sm:inline">Open</span>
            </a>
          )}

          {hasMultiple && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-label={expanded ? 'Collapse pinned messages' : 'Show all pinned messages'}
              title={expanded ? 'Collapse pinned messages' : 'View all pinned messages'}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/6 hover:bg-white/12 text-[11px] font-semibold text-[#E5E2F5] transition-colors cursor-pointer"
            >
              <span>{pinnedMessages.length}</span>
              {expanded ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          {!hasMultiple && (
            <button
              type="button"
              disabled={unpinningId === latest.id}
              onClick={() => onUnpin(latest)}
              aria-label="Unpin message"
              title="Unpin message"
              className="p-1.5 rounded-lg text-[#B8B4CC] hover:text-[#FFD24A] hover:bg-white/10 disabled:opacity-40 transition-colors cursor-pointer"
            >
              <PinOff className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Expanded Pinned Messages List */}
      {expanded && hasMultiple && (
        <div className="max-h-40 overflow-y-auto overscroll-contain border-t border-white/8 divide-y divide-white/6 milon-scroll bg-[#0B0816]">
          {pinnedMessages.map((msg) => {
            const urls = msg.text ? extractSafeUrls(msg.text) : [];
            const directLink =
              urls[0] ||
              (msg.attachmentUrl && /^https?:\/\//i.test(msg.attachmentUrl)
                ? msg.attachmentUrl
                : '');
            const isImg = msg.attachmentMime.startsWith('image/');
            return (
              <div
                key={msg.id}
                className="px-3.5 sm:px-4 py-2 flex items-center justify-between gap-2.5 hover:bg-white/4 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onJumpToMessage?.(msg.id)}
                  className="min-w-0 flex-1 text-left cursor-pointer group"
                >
                  <div className="flex items-center gap-1.5 text-[10px] text-[#A5A0BD]">
                    <span className="font-semibold text-[#FFD24A]">
                      {getSenderLabel(msg.sender, viewerRole, playerLabel)}
                    </span>
                    {msg.attachmentName && (
                      <span className="inline-flex items-center gap-1 text-[#C4C0D8]">
                        {isImg ? (
                          <ImageIcon className="w-3 h-3" />
                        ) : (
                          <FileText className="w-3 h-3" />
                        )}
                      </span>
                    )}
                    {msg.createdAt && (
                      <span>
                        &middot;{' '}
                        {msg.createdAt.toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#F4F2FA] truncate group-hover:text-[#FFD24A] transition-colors">
                    {getPinnedPreviewText(msg)}
                  </p>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  {directLink && (
                    <a
                      href={directLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open link"
                      aria-label={`Open link ${directLink}`}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#FFD24A]/15 hover:bg-[#FFD24A]/25 text-[11px] font-semibold text-[#FFD24A] transition-colors"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Link</span>
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={unpinningId === msg.id}
                    onClick={() => onUnpin(msg)}
                    aria-label="Unpin message"
                    title="Unpin message"
                    className="p-1.5 rounded-md text-[#B8B4CC] hover:text-[#FFD24A] hover:bg-white/10 disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    <PinOff className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
