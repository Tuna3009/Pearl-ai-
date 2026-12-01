import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Download, Smartphone, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function PwaInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showMobileGuide, setShowMobileGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) {
    return null;
  }

  const currentUrl =
    typeof window !== 'undefined' ? window.location.origin : '';

  const handleCopyUrl = async () => {
    if (!currentUrl) return;
    try {
      await navigator.clipboard.writeText(currentUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#243957] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/50 hover:bg-[#15243B] hover:text-sky-200"
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">Cài lên điện thoại</span>
        <span className="sm:hidden">Cài app</span>
      </button>
    );
  }

  const modalNode =
    showMobileGuide && typeof document !== 'undefined'
      ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-mobile-guide-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#050A12]/80 p-4 backdrop-blur-[2px]"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowMobileGuide(false);
            }}
          >
            <div className="w-full max-w-md rounded-xl border border-[#1C2D45] bg-[#101C2E] p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium tracking-[0.01em] text-sky-300">
                    Chạy trực tuyến 24/7 trên Cloud
                  </p>
                  <h2 id="pwa-mobile-guide-title" className="mt-1.5 text-base font-semibold text-slate-50">
                    Mở Pearl Pulse trên điện thoại khi tắt laptop
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMobileGuide(false)}
                  aria-label="Đóng hướng dẫn mở trên điện thoại"
                  className="rounded-md p-1 text-slate-400 hover:bg-[#15243B] hover:text-slate-100"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <p className="mt-3 text-[13px] leading-[1.65] text-slate-300">
                Ứng dụng chạy trực tiếp trên máy chủ đám mây nên bạn có thể mở bằng 4G/Wi-Fi trên điện thoại bất cứ lúc nào ngay cả khi tắt hoàn toàn laptop.
              </p>

              {currentUrl && (
                <div className="mt-4 flex items-center gap-2 rounded-md border border-[#1C2D45] bg-[#09111E] p-2.5">
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-sky-300">
                    {currentUrl}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl()}
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-[#243957] px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:bg-[#15243B]"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
                        Đã chép
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Chép link
                      </>
                    )}
                  </button>
                </div>
              )}

              <ol className="mt-4 space-y-2 text-[13px] leading-[1.6] text-slate-300">
                {isIOS ? (
                  <>
                    <li>1. Mở link trên bằng trình duyệt <strong>Safari</strong> trên iPhone.</li>
                    <li>2. Nhấn nút <strong>Chia sẻ (Share)</strong> ở thanh dưới màn hình.</li>
                    <li>3. Chọn <strong>Thêm vào màn hình chính (Add to Home Screen)</strong> để mở như app.</li>
                  </>
                ) : (
                  <>
                    <li>1. Gửi link web này sang điện thoại (Zalo/Telegram) và mở bằng Safari (iPhone) hoặc Chrome (Android).</li>
                    <li>2. Trên <strong>iPhone</strong>: nhấn nút Chia sẻ → <strong>Thêm vào màn hình chính</strong>.</li>
                    <li>3. Trên <strong>Android</strong>: nhấn menu 3 chấm → <strong>Cài đặt ứng dụng / Thêm vào màn hình chính</strong>.</li>
                  </>
                )}
              </ol>

              <button
                type="button"
                onClick={() => setShowMobileGuide(false)}
                className="mt-5 w-full rounded-md bg-sky-400 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-300"
              >
                Đã hiểu
              </button>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        type="button"
        onClick={() => setShowMobileGuide(true)}
        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#243957] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/50 hover:bg-[#15243B] hover:text-sky-200"
      >
        <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">Xem trên ĐT</span>
        <span className="sm:hidden">Mở ĐT</span>
      </button>
      {modalNode}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 rounded-md border border-amber-500/40 bg-[#101C2E] px-3.5 py-2 text-xs font-medium text-amber-200"
    >
      Đang ngoại tuyến — Hiển thị dữ liệu đã tải gần nhất.
    </div>
  );
}
