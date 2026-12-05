import type { GameEvent } from "@lupus/protocol";
import { formatEvent } from "../format.ts";

interface EventFeedProps {
  events: GameEvent[];
  focused: boolean;
  title?: string;
}

export function EventFeed({
  events,
  focused,
  title = "对局事件流",
}: EventFeedProps) {
  const formatted = events
    .map(formatEvent)
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return (
    <box
      border
      borderColor={focused ? "#7aa2f7" : "#414868"}
      title={title}
      flexGrow={1}
      flexDirection="column"
    >
      <scrollbox
        focused={focused}
        stickyScroll
        stickyStart="bottom"
        style={{
          flexGrow: 1,
          paddingLeft: 1,
          paddingRight: 1,
          viewportOptions: {
            backgroundColor: "#1a1b26",
          },
          scrollbarOptions: {
            trackOptions: {
              foregroundColor: "#7aa2f7",
              backgroundColor: "#292e42",
            },
          },
        }}
      >
        {formatted.length === 0 ? (
          <text fg="#565f89">等待对局事件...</text>
        ) : (
          formatted.map((item) => (
            <box key={item.seq} marginBottom={0} width="100%">
              <text>
                <span fg={item.tagColor}>{`[${item.tag}] `}</span>
                <span fg={item.bodyColor ?? (item.isPrivate ? "#a9b1d6" : "#c0caf5")}>
                  {item.body}
                </span>
              </text>
            </box>
          ))
        )}
      </scrollbox>
    </box>
  );
}
