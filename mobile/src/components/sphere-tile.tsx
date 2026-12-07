/** Плитка сферы на рабочем столе: значок, процент цели (у «Здоровья» — индекс), цель и шаги на сегодня. */
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { useApp } from "@/data/store";
import { todayKey } from "@/lib/date";
import { Sphere, sphereBadge, sphereTasks } from "@/lib/spheres";
import { Ionicons, ProgressBar } from "@/ui";
import { colors } from "@/theme";

export function SphereTile({
  sphere: s,
  wide,
}: {
  sphere: Sphere;
  wide?: boolean;
}) {
  const { state } = useApp();
  const today = todayKey();
  const tasks = sphereTasks(state.tasks, s, today);
  const done = tasks.filter((t) => t.completions[today]).length;
  const badge = sphereBadge(state, s);
  const subtitle =
    s.goal?.result ||
    (s.goal
      ? "Цель не заполнена"
      : s.kind === "health"
        ? "Шаги, анализы, индекс"
        : s.kind === "blog"
          ? "Публикации и лента команды"
          : "");

  const body = (
    <View
      style={{
        flex: 1,
        minHeight: wide ? 128 : 168,
        backgroundColor: colors.card,
        borderRadius: 18,
        padding: 12,
        gap: 8,
        borderTopWidth: 4,
        borderTopColor: s.color,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "flex-start",
        }}
      >
        <View
          style={{
            width: 34,
            height: 34,
            borderRadius: 10,
            backgroundColor: s.dim,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Ionicons name={s.icon} size={18} color={s.color} />
        </View>
        {badge ? (
          <View style={{ alignItems: "flex-end" }}>
            <Text style={{ fontSize: 17, fontWeight: "800", color: s.color }}>
              {badge.value}
            </Text>
            <Text
              style={{ fontSize: 9, color: colors.textSecondary, marginTop: 1 }}
            >
              {badge.label}
            </Text>
          </View>
        ) : null}
      </View>
      <Text
        style={{
          fontSize: wide ? 15 : 14,
          fontWeight: "700",
          color: colors.text,
        }}
        numberOfLines={1}
      >
        {s.title}
      </Text>
      <Text
        style={{
          fontSize: 11,
          lineHeight: 15,
          color:
            s.goal && !s.goal.result ? colors.orange : colors.textSecondary,
        }}
        numberOfLines={3}
      >
        {subtitle}
      </Text>
      {s.goal ? (
        <View style={{ marginTop: "auto", gap: 5 }}>
          <ProgressBar
            value={tasks.length ? done / tasks.length : 0}
            color={s.color}
            height={5}
          />
          <Text
            style={{
              fontSize: 11,
              color:
                tasks.length && done < tasks.length
                  ? colors.text
                  : colors.textSecondary,
            }}
          >
            {tasks.length
              ? `${done} из ${tasks.length} шагов`
              : "Шагов на сегодня нет"}
          </Text>
        </View>
      ) : null}
    </View>
  );

  return (
    <Pressable
      style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.85 : 1 })}
      accessibilityRole="button"
      accessibilityLabel={`${s.title}${badge ? `, ${badge.value} ${badge.label}` : ""}`}
      onPress={() =>
        router.push({ pathname: "/sphere/[key]", params: { key: s.key } })
      }
    >
      {body}
    </Pressable>
  );
}
