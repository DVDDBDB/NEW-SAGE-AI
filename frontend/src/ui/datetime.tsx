import DateTimePicker from "@react-native-community/datetimepicker";
import dayjs from "dayjs";
import { useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";

import { fonts, makeStyles, radius, spacing, useTheme } from "@/src/theme";
import { Icon } from "@/src/ui/icon";

function merge(base: Date, picked: Date, part: "date" | "time"): Date {
  const d = new Date(base.getTime());
  if (part === "date") {
    d.setFullYear(picked.getFullYear(), picked.getMonth(), picked.getDate());
  } else {
    d.setHours(picked.getHours(), picked.getMinutes(), 0, 0);
  }
  return d;
}

export function DateTimeField({
  label,
  value,
  onChange,
  showTime = true,
  testID,
}: {
  label: string;
  value: string | null;
  onChange: (iso: string | null) => void;
  showTime?: boolean;
  testID?: string;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const [show, setShow] = useState<null | "date" | "time">(null);
  const date = value ? new Date(value) : new Date();
  const web = Platform.OS === "web";

  const emit = (d: Date) => onChange(d.toISOString());

  return (
    <View style={{ gap: 6 }} testID={testID}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={s.label}>{label}</Text>
        {value ? (
          <Pressable onPress={() => onChange(null)} hitSlop={8}>
            <Text style={s.clear}>Clear</Text>
          </Pressable>
        ) : null}
      </View>

      {web ? (
        <View style={{ flexDirection: "row", gap: spacing.sm, alignItems: "center", flexWrap: "wrap" }}>
          <DateTimePicker
            value={date}
            mode="date"
            display="default"
            onChange={(_e: any, d?: Date) => d && emit(merge(date, d, "date"))}
          />
          {showTime ? (
            <DateTimePicker
              value={date}
              mode="time"
              display="default"
              onChange={(_e: any, d?: Date) => d && emit(merge(date, d, "time"))}
            />
          ) : null}
        </View>
      ) : (
        <View style={{ flexDirection: "row", gap: spacing.sm }}>
          <Pressable testID={testID ? `${testID}-date` : undefined} onPress={() => setShow("date")} style={s.pill}>
            <Icon name="calendar-outline" size={15} color={colors.brandPrimary} />
            <Text style={s.pillText}>{value ? dayjs(value).format("MMM D, YYYY") : "Set date"}</Text>
          </Pressable>
          {showTime ? (
            <Pressable testID={testID ? `${testID}-time` : undefined} onPress={() => setShow("time")} style={s.pill}>
              <Icon name="time-outline" size={15} color={colors.brandPrimary} />
              <Text style={s.pillText}>{value ? dayjs(value).format("h:mm A") : "Set time"}</Text>
            </Pressable>
          ) : null}
          {show ? (
            <DateTimePicker
              value={date}
              mode={show}
              display="default"
              onChange={(_e: any, d?: Date) => {
                setShow(null);
                if (d) emit(merge(date, d, show));
              }}
            />
          ) : null}
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  label: { color: colors.onSurfaceTertiary, fontFamily: fonts.medium, fontSize: 12.5 },
  clear: { color: colors.error, fontFamily: fonts.semibold, fontSize: 12 },
  pill: {
    flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 10, paddingHorizontal: 12,
    borderRadius: radius.md, backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.border,
  },
  pillText: { color: colors.onSurface, fontFamily: fonts.medium, fontSize: 13 },
}));
