// Collapsible "Version history" for any editable item. Reads the server-side
// revision snapshots captured on each edit (GET /revisions/{coll}/{id}).
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, View, Text } from "react-native";

import { api } from "@/src/api";
import { calendarLabel, fmtDateTime } from "@/src/format";
import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Icon } from "@/src/ui/icon";
import { Muted } from "@/src/ui/kit";

function snapshotLine(snap: any): string {
  const when = snap?.due_at || snap?.start_at || snap?.remind_at;
  const bits = [snap?.priority, when ? calendarLabel(when) : ""].filter(Boolean);
  return bits.join(" · ");
}

export function RevisionHistory({ coll, itemId }: { coll: string; itemId: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const { data } = useQuery<any[]>({
    queryKey: ["revisions", coll, itemId],
    queryFn: () => api.get(`/revisions/${coll}/${itemId}`),
    enabled: !!itemId,
  });

  const count = data?.length ?? 0;

  return (
    <View style={s.wrap}>
      <Pressable testID="revision-toggle" onPress={() => setOpen((v) => !v)} style={s.head}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="time-outline" size={16} color={colors.brandPrimary} />
          <Text style={s.title}>Version history{count ? ` (${count})` : ""}</Text>
        </View>
        <Icon name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
      </Pressable>
      {open ? (
        count ? (
          <View style={{ gap: spacing.sm, marginTop: spacing.sm }}>
            {data!.map((rev) => {
              const snap = rev.snapshot || {};
              return (
                <View key={rev.id} style={s.row} testID={`revision-${rev.id}`}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.snapTitle} numberOfLines={1}>{snap.title || snap.body || "Untitled"}</Text>
                    {snapshotLine(snap) ? <Muted style={{ fontSize: 12 }}>{snapshotLine(snap)}</Muted> : null}
                  </View>
                  <Muted style={{ fontSize: 11 }}>{fmtDateTime(rev.created_at)}</Muted>
                </View>
              );
            })}
          </View>
        ) : (
          <Muted style={{ marginTop: spacing.sm }}>No earlier versions yet. Edits you make will appear here.</Muted>
        )
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { backgroundColor: colors.surfaceSecondary, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { color: colors.onSurface, fontFamily: fonts.semibold, fontSize: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border },
  snapTitle: { color: colors.onSurface, fontFamily: fonts.medium, fontSize: 14 },
}));
