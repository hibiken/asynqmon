import type { Theme } from "@material-ui/core/styles";

export function chartTooltipProps(theme: Theme) {
  const { action, background, divider, text } = theme.palette;
  return {
    contentStyle: {
      backgroundColor: background.paper,
      borderColor: divider,
      color: text.primary,
    },
    itemStyle: { color: text.primary },
    cursor: { fill: action.hover, stroke: divider },
  };
}
