import { Download } from 'lucide-react';

export type WorkbenchTab = 'imaging' | 'agent' | 'medcalc' | 'specs';

interface TopNavProps {
  activeTab: WorkbenchTab;
  onSelectTab: (tab: WorkbenchTab) => void;
  onExportReport: () => void;
}

const NAV_ITEMS: Array<{ id: WorkbenchTab; label: string }> = [
  { id: 'imaging', label: '影像分析' },
  { id: 'agent', label: '智能体问诊' },
  { id: 'medcalc', label: '临床计算' },
  { id: 'specs', label: '模型规格' },
];

export function TopNav({ activeTab, onSelectTab, onExportReport }: TopNavProps) {
  return (
    <>
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 h-14 md:h-16 flex items-center justify-between gap-4 md:gap-8">
          {/* Zone 1: Single-element brand wordmark */}
          <button
            type="button"
            onClick={() => onSelectTab('imaging')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-700"
          >
            MedGemma 2
          </button>

          {/* Zone 2: Clean single-line text navigation (desktop) */}
          <nav
            aria-label="主工作台导航"
            role="tablist"
            className="hidden md:flex items-center gap-7"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectTab(item.id)}
                  className={`relative py-5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                    active ? 'text-teal-800' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-0.5 bg-teal-700"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={onExportReport}
              className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
            >
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>导出报告</span>
            </button>
          </div>
        </div>
      </header>

      {/* Non-sticky mobile tab strip so all 4 labels remain 100% readable without clipping or exceeding mobile sticky budget */}
      <nav
        aria-label="移动端工作台导航"
        role="tablist"
        className="md:hidden bg-white border-b border-slate-200 px-4"
      >
        <div className="grid grid-cols-4 gap-1">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectTab(item.id)}
                className={`relative py-3 text-xs font-medium text-center transition-colors whitespace-nowrap ${
                  active ? 'text-teal-800' : 'text-slate-600'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-2 bottom-0 h-0.5 bg-teal-700"
                  />
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
