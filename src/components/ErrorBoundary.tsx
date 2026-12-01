import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

const CHUNK_RELOAD_GUARD_KEY = 'pearl_pulse_chunk_reload_at';

function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /Loading chunk/i.test(msg) ||
    /ChunkLoadError/i.test(msg)
  );
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Ứng dụng gặp sự cố hiển thị tạm thời.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[PearlPulse] Caught render error:', error, info.componentStack);

    // Clear volatile live snapshot cache so a corrupted payload cannot cause a crash loop
    try {
      window.localStorage.removeItem('pearl_pulse_live_snapshot_v1');
    } catch {
      // Ignore storage access errors
    }

    // Automatically reload once when a dynamic chunk hash went stale after an update
    if (isChunkLoadError(error)) {
      try {
        const lastReload = Number(window.sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY) || '0');
        if (Date.now() - lastReload > 15000) {
          window.sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(Date.now()));
          window.location.reload();
        }
      } catch {
        // Ignore sessionStorage errors
      }
    }
  }

  handleHardReload = () => {
    try {
      window.localStorage.removeItem('pearl_pulse_live_snapshot_v1');
    } catch {
      // Ignore
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09111E] px-4 text-slate-100">
        <div className="w-full max-w-md rounded-xl border border-[#1C2D45] bg-[#101C2E] p-6">
          <p className="text-xs font-medium text-sky-300">Pearl Pulse · Khôi phục phiên</p>
          <h1 className="mt-1.5 text-lg font-semibold text-slate-50">
            Trang vừa gặp gián đoạn tạm thời
          </h1>
          <p className="mt-2.5 text-[13.5px] leading-relaxed text-slate-300">
            Bộ đệm tạm đã được tự động dọn sạch để tránh lỗi lặp lại. Nhấn nút bên dưới để tải lại
            dữ liệu đào Pearl và giá Gate.io mới nhất.
          </p>
          <button
            type="button"
            onClick={this.handleHardReload}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-md bg-sky-400 px-4 py-2.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-300"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Tải lại Pearl Pulse
          </button>
        </div>
      </div>
    );
  }
}
