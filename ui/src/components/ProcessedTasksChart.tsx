import React from "react";
import { chartTooltipProps } from "./chartStyles";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { useTheme, Theme } from "@material-ui/core/styles";

interface Props {
  data: ProcessedStats[];
}

interface ProcessedStats {
  queue: string; // name of the queue.
  succeeded: number; // number of tasks succeeded.
  failed: number; // number of tasks failed.
}

function ProcessedTasksChart(props: Props) {
  const theme = useTheme<Theme>();
  return (
    <ResponsiveContainer>
      <BarChart data={props.data} maxBarSize={120}>
        <CartesianGrid stroke={theme.palette.divider} strokeDasharray="3 3" />
        <XAxis dataKey="queue" stroke={theme.palette.text.secondary} />
        <YAxis stroke={theme.palette.text.secondary} />
        <Tooltip {...chartTooltipProps(theme)} />
        <Legend />
        <Bar
          dataKey="succeeded"
          stackId="a"
          fill={theme.palette.success.main}
        />
        <Bar dataKey="failed" stackId="a" fill={theme.palette.error.main} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export default ProcessedTasksChart;
