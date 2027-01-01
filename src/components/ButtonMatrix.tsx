import { BUTTON_KEYBINDS, BUTTON_LABELS, type ButtonKey, type WiiButtons } from '../types/wiimote';

interface ButtonMatrixProps {
  buttons: WiiButtons;
  pressCounts: Record<ButtonKey, number>;
  onVirtualPress: (key: ButtonKey, down: boolean) => void;
  interactive: boolean;
}

function TactileButton({
  id,
  active,
  count,
  shape = 'round',
  className = '',
  interactive,
  onVirtualPress,
}: {
  id: ButtonKey;
  active: boolean;
  count: number;
  shape?: 'round' | 'pill' | 'square';
  className?: string;
  interactive: boolean;
  onVirtualPress: (key: ButtonKey, down: boolean) => void;
}) {
  const shapeCls =
    shape === 'round' ? 'rounded-full' : shape === 'pill' ? 'rounded-full px-4' : 'rounded-lg';

  return (
    <button
      type="button"
      onPointerDown={() => interactive && onVirtualPress(id, true)}
      onPointerUp={() => interactive && onVirtualPress(id, false)}
      onPointerLeave={() => interactive && active && onVirtualPress(id, false)}
      title={`${BUTTON_LABELS[id]} · Key: ${BUTTON_KEYBINDS[id]} · Presses: ${count}`}
      className={`select-none font-semibold transition-all duration-100 ${shapeCls} ${
        active
          ? 'scale-[0.95] border-[#0096C7] bg-[#0096C7] text-white dark:border-cyan-400 dark:bg-cyan-500 dark:text-slate-950'
          : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-slate-600'
      } border ${className}`}
    >
      {BUTTON_LABELS[id]}
    </button>
  );
}

export function ButtonMatrix({
  buttons,
  pressCounts,
  onVirtualPress,
  interactive,
}: ButtonMatrixProps) {
  const totalPresses = Object.values(pressCounts).reduce((a, b) => a + b, 0);
  const activeList = (Object.keys(buttons) as ButtonKey[]).filter((k) => buttons[k]);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Button Matrix</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {activeList.length > 0
              ? `Active: ${activeList.map((k) => BUTTON_LABELS[k]).join(' + ')}`
              : 'Press physical buttons, keyboard keys, or click below'}
          </p>
        </div>
        <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
          {totalPresses} presses
        </span>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {/* Visual Controller Face Cluster */}
        <div className="flex flex-col items-center justify-center gap-4 rounded-lg bg-slate-50/80 p-4 dark:bg-slate-950/50">
          {/* D-Pad Cross */}
          <div className="grid grid-cols-3 grid-rows-3 gap-1.5">
            <div />
            <TactileButton
              id="up"
              active={buttons.up}
              count={pressCounts.up}
              shape="square"
              className="h-10 w-10 text-xs"
              interactive={interactive}
              onVirtualPress={onVirtualPress}
            />
            <div />
            <TactileButton
              id="left"
              active={buttons.left}
              count={pressCounts.left}
              shape="square"
              className="h-10 w-10 text-xs"
              interactive={interactive}
              onVirtualPress={onVirtualPress}
            />
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-200/70 text-[10px] font-mono text-slate-400 dark:bg-slate-800">
              +
            </div>
            <TactileButton
              id="right"
              active={buttons.right}
              count={pressCounts.right}
              shape="square"
              className="h-10 w-10 text-xs"
              interactive={interactive}
              onVirtualPress={onVirtualPress}
            />
            <div />
            <TactileButton
              id="down"
              active={buttons.down}
              count={pressCounts.down}
              shape="square"
              className="h-10 w-10 text-xs"
              interactive={interactive}
              onVirtualPress={onVirtualPress}
            />
            <div />
          </div>

          {/* Primary A & Rear B */}
          <div className="flex items-center gap-3">
            <TactileButton
              id="a"
              active={buttons.a}
              count={pressCounts.a}
              shape="round"
              className="h-14 w-14 text-base"
              interactive={interactive}
              onVirtualPress={onVirtualPress}
            />
            <TactileButton
              id="b"
              active={buttons.b}
              count={pressCounts.b}
              shape="square"
              className="h-11 px-5 text-sm"
              interactive={interactive}
              onVirtualPress={onVirtualPress}
            />
          </div>

          {/* -, Home, + */}
          <div className="flex items-center gap-2">
            <TactileButton
              id="minus"
              active={buttons.minus}
              count={pressCounts.minus}
              shape="round"
              className="h-9 w-9 text-sm"
              interactive={interactive}
              onVirtualPress={onVirtualPress}
            />
            <TactileButton
              id="home"
              active={buttons.home}
              count={pressCounts.home}
              shape="pill"
              className="h-9 text-xs"
              interactive={interactive}
              onVirtualPress={onVirtualPress}
            />
            <TactileButton
              id="plus"
              active={buttons.plus}
              count={pressCounts.plus}
              shape="round"
              className="h-9 w-9 text-sm"
              interactive={interactive}
              onVirtualPress={onVirtualPress}
            />
          </div>

          {/* 1 & 2 */}
          <div className="flex items-center gap-3">
            <TactileButton
              id="one"
              active={buttons.one}
              count={pressCounts.one}
              shape="round"
              className="h-10 w-10 text-sm"
              interactive={interactive}
              onVirtualPress={onVirtualPress}
            />
            <TactileButton
              id="two"
              active={buttons.two}
              count={pressCounts.two}
              shape="round"
              className="h-10 w-10 text-sm"
              interactive={interactive}
              onVirtualPress={onVirtualPress}
            />
          </div>
        </div>

        {/* Clean Press Count & Keybind Table */}
        <div className="overflow-hidden rounded-lg border border-slate-100 dark:border-slate-800">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2 font-medium">Input</th>
                <th className="px-3 py-2 font-medium">Key</th>
                <th className="px-3 py-2 text-right font-medium">State</th>
                <th className="px-3 py-2 text-right font-medium">Hits</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(Object.keys(buttons) as ButtonKey[]).map((key) => (
                <tr
                  key={key}
                  className={
                    buttons[key]
                      ? 'bg-sky-50/70 dark:bg-cyan-950/30'
                      : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
                  }
                >
                  <td className="px-3 py-1.5 font-medium text-slate-900 dark:text-slate-100">
                    {BUTTON_LABELS[key]}
                  </td>
                  <td className="px-3 py-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {BUTTON_KEYBINDS[key]}
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono text-[11px]">
                    <span
                      className={
                        buttons[key]
                          ? 'font-semibold text-[#0096C7] dark:text-cyan-400'
                          : 'text-slate-400'
                      }
                    >
                      {buttons[key] ? 'DOWN' : 'IDLE'}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {pressCounts[key]}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
