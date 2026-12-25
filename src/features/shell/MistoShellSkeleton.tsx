"use client";
/** 刷新与首屏同步骨架图：完整还原顶部导航、左侧频道栏、中间主工作区与右侧成员栏布局，避免白屏闪烁。 */
import { AmbientBackdrop } from "@/shared/ui/AmbientBackdrop";
import { MistoLogo } from "@/shared/ui/MistoLogo";

export function MistoShellSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="正在恢复会话与同步社群数据"
      className="relative flex h-dvh flex-col overflow-clip bg-[var(--e-bg)] text-[var(--e-ink)]"
    >
      <AmbientBackdrop mode="contained" />

      {/* 顶部极简导航骨架 */}
      <header className="relative z-20 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[var(--e-border)] bg-[var(--e-header-glass)] px-4 shadow-[0_1px_2px_rgba(16,22,48,0.03)] backdrop-blur-2xl sm:px-6 md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <div className="flex items-center gap-2.5">
          <MistoLogo className="h-7 w-7 shrink-0 opacity-85" />
          <div className="hidden h-4 w-14 animate-pulse rounded-md bg-[var(--e-subtle)] sm:block" />
          <span className="hidden opacity-20 sm:inline">/</span>
          <div className="h-8 w-36 animate-pulse rounded-full bg-[var(--e-subtle)]" />
        </div>

        <div className="hidden items-center gap-1.5 rounded-full bg-[var(--e-subtle)] p-1 md:flex">
          <div className="h-7 w-14 animate-pulse rounded-full bg-[var(--e-surface)]" />
          <div className="h-7 w-14 animate-pulse rounded-full bg-[var(--e-surface)]/50" />
          <div className="h-7 w-14 animate-pulse rounded-full bg-[var(--e-surface)]/50" />
          <div className="h-7 w-16 animate-pulse rounded-full bg-[var(--e-surface)]/50" />
        </div>

        <div className="flex items-center justify-end gap-2">
          <div className="h-8 w-8 animate-pulse rounded-full bg-[var(--e-subtle)]" />
          <div className="h-8 w-8 animate-pulse rounded-full bg-[var(--e-subtle)]" />
          <div className="h-8 w-8 animate-pulse rounded-full bg-[var(--e-subtle)]" />
          <div className="ml-1 h-9 w-24 animate-pulse rounded-full bg-[var(--e-subtle)]" />
        </div>
      </header>

      {/* 主工作区三栏骨架 */}
      <main className="relative z-10 mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 gap-4 p-4 sm:px-6">
        {/* 左侧频道目录骨架 */}
        <aside className="hidden w-[228px] shrink-0 flex-col gap-4 rounded-[20px] border border-[var(--e-border)] bg-[var(--e-rail-glass)] p-3.5 shadow-[var(--e-rail-shadow)] backdrop-blur-xl md:flex">
          <div className="h-8 w-full animate-pulse rounded-[10px] bg-[var(--e-subtle)]" />
          <div className="space-y-2.5">
            <div className="h-3 w-20 animate-pulse rounded bg-[var(--e-subtle)]" />
            <div className="h-8 w-full animate-pulse rounded-lg bg-[var(--e-active)]/70" />
            <div className="h-8 w-5/6 animate-pulse rounded-lg bg-[var(--e-subtle)]" />
            <div className="h-8 w-4/5 animate-pulse rounded-lg bg-[var(--e-subtle)]" />
          </div>
          <div className="space-y-2.5 pt-2">
            <div className="h-3 w-24 animate-pulse rounded bg-[var(--e-subtle)]" />
            <div className="h-8 w-full animate-pulse rounded-lg bg-[var(--e-subtle)]" />
            <div className="h-8 w-3/4 animate-pulse rounded-lg bg-[var(--e-subtle)]" />
          </div>
        </aside>

        {/* 中间主内容卡片骨架 */}
        <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[20px] border border-[var(--e-border)] bg-[var(--e-glass)] backdrop-blur-xl shadow-[var(--e-shadow)]">
          <div className="flex items-center justify-between border-b border-[var(--e-border)] px-6 py-4">
            <div className="space-y-1.5">
              <div className="h-4 w-36 animate-pulse rounded-md bg-[var(--e-subtle)]" />
              <div className="h-3 w-52 animate-pulse rounded-md bg-[var(--e-subtle)]/70" />
            </div>
            <div className="flex items-center gap-2">
              <div className="h-8 w-16 animate-pulse rounded-[9px] bg-[var(--e-subtle)]" />
              <div className="h-8 w-20 animate-pulse rounded-[9px] bg-[var(--e-subtle)]" />
            </div>
          </div>

          <div className="flex-1 space-y-5 p-6">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="flex items-start gap-3">
                <div className="h-9 w-9 shrink-0 animate-pulse rounded-full bg-[var(--e-subtle)]" />
                <div className="flex-1 space-y-2">
                  <div className="flex items-center gap-2">
                    <div className="h-3.5 w-20 animate-pulse rounded bg-[var(--e-subtle)]" />
                    <div className="h-3 w-10 animate-pulse rounded bg-[var(--e-subtle)]/70" />
                  </div>
                  <div
                    className="h-4 animate-pulse rounded-md bg-[var(--e-subtle)]/80"
                    style={{ width: idx % 2 === 0 ? "68%" : "48%" }}
                  />
                  {idx % 2 === 0 && (
                    <div className="h-4 w-2/5 animate-pulse rounded-md bg-[var(--e-subtle)]/60" />
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-[var(--e-border)] p-4">
            <div className="h-11 w-full animate-pulse rounded-[14px] bg-[var(--e-subtle)]" />
          </div>
        </section>

        {/* 右侧成员栏骨架 */}
        <aside className="hidden w-[220px] shrink-0 flex-col gap-3 rounded-[20px] border border-[var(--e-border)] bg-[var(--e-rail-glass)] p-4 shadow-[var(--e-rail-shadow)] backdrop-blur-xl lg:flex">
          <div className="h-3.5 w-24 animate-pulse rounded bg-[var(--e-subtle)]" />
          {[0, 1, 2, 3, 4].map((idx) => (
            <div key={idx} className="flex items-center gap-2.5 py-1">
              <div className="h-8 w-8 shrink-0 animate-pulse rounded-full bg-[var(--e-subtle)]" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3 w-20 animate-pulse rounded bg-[var(--e-subtle)]" />
                <div className="h-2.5 w-14 animate-pulse rounded bg-[var(--e-subtle)]/70" />
              </div>
            </div>
          ))}
        </aside>
      </main>
    </div>
  );
}
