"use client";

import { useState, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/Icon";

/* The subscriber page's tabs: one group of settings at a time under the page
   header, on a phone and a desktop alike.

   Every panel stays mounted and the others are only hidden, so a form half
   typed on one tab is still there after a look at another, and the server
   content inside each is rendered once. The open tab is kept in the address
   (`?tab=`) through `history.replaceState`, which Next follows without asking
   the server for the page again; the page reads it back on a reload. */

export interface ProfileTab {
  id: string;
  label: string;
  icon: IconName;
  content: ReactNode;
}

export default function ProfileTabs({
  tabs,
  initialTab,
}: {
  tabs: ProfileTab[];
  initialTab?: string;
}) {
  const [active, setActive] = useState(
    tabs.some((t) => t.id === initialTab) ? initialTab! : tabs[0]?.id,
  );

  const select = (id: string) => {
    setActive(id);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", id);
    window.history.replaceState(null, "", url);
  };

  return (
    <div className="sub-tabs">
      <div className="ui-segment sub-tabs-bar" role="tablist" aria-label="أقسام صفحة المشترك">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`sub-tab-${t.id}`}
            aria-controls={`sub-panel-${t.id}`}
            aria-selected={active === t.id}
            className="ui-tab"
            onClick={() => select(t.id)}
          >
            <Icon name={t.icon} />
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {tabs.map((t) => (
        <div
          key={t.id}
          role="tabpanel"
          id={`sub-panel-${t.id}`}
          aria-labelledby={`sub-tab-${t.id}`}
          hidden={active !== t.id}
          className="sub-tab-panel"
        >
          {t.content}
        </div>
      ))}
    </div>
  );
}
