import React from "react";
import { Link } from "react-router-dom";
import Button from "@material-ui/core/Button";
import ButtonGroup from "@material-ui/core/ButtonGroup";
import Chip from "@material-ui/core/Chip";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";
import { RedisConnection, RedisSelection } from "../api";
import { connectionHome } from "../paths";

const useStyles = makeStyles((theme) => ({
  root: {
    marginLeft: "auto",
    display: "flex",
    gap: theme.spacing(2),
    overflowX: "auto",
  },
  group: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
  },
  link: {
    textTransform: "none",
    whiteSpace: "nowrap",
  },
  name: {
    whiteSpace: "pre",
  },
  current: {
    fontWeight: theme.typography.fontWeightBold,
    backgroundColor: theme.palette.action.selected,
  },
}));

interface Props {
  connections: RedisConnection[];
  selected: RedisConnection | null;
}

interface Choice {
  label: string;
  target: RedisSelection;
}

interface LinksProps {
  kind: "Environment" | "Service";
  choices: Choice[];
  active?: string;
  showLabel?: boolean;
}

function Name({ value }: { value: string }) {
  const classes = useStyles();
  return (
    <bdi className={classes.name}>{value.trim() ? value : JSON.stringify(value)}</bdi>
  );
}

function SelectionLinks({ kind, choices, active, showLabel }: LinksProps) {
  const classes = useStyles();
  return (
    <nav className={classes.group} aria-label={`Redis ${kind.toLowerCase()}s`}>
      {showLabel && <Typography variant="body2">{kind}</Typography>}
      <ButtonGroup size="small" color="primary">
        {choices.map(({ label, target }) => (
          <Button
            key={label}
            component={Link}
            role="link"
            to={connectionHome(target)}
            aria-current={label === active ? "true" : undefined}
            className={label === active ? `${classes.link} ${classes.current}` : classes.link}
          >
            <Name value={label} />
          </Button>
        ))}
      </ButtonGroup>
    </nav>
  );
}

export default function ConnectionSelector({ connections, selected }: Props) {
  const classes = useStyles();
  if (connections.length === 0) {
    return null;
  }

  if (connections[0].environment === undefined) {
    if (connections.length === 1 && selected) {
      return selected.name === "default" ? null : (
        <div className={classes.root}>
          <Chip size="small" label={<Name value={selected.name} />} />
        </div>
      );
    }
    return (
      <div className={classes.root}>
        <SelectionLinks
          kind="Environment"
          choices={connections.map((target) => ({ label: target.name, target }))}
          active={selected?.name}
        />
      </div>
    );
  }

  const environments = new Map<string, RedisConnection>();
  connections.forEach((connection) => {
    const { environment, name } = connection;
    if (environment !== undefined && (!environments.has(environment) || name === selected?.name)) {
      environments.set(environment, connection);
    }
  });
  const services = connections.filter(({ environment }) => environment === selected?.environment);
  return (
    <div className={classes.root}>
      <SelectionLinks
        kind="Environment"
        choices={Array.from(environments, ([label, target]) => ({ label, target }))}
        active={selected?.environment}
        showLabel
      />
      {selected && (
        <SelectionLinks
          kind="Service"
          choices={services.map((target) => ({ label: target.name, target }))}
          active={selected.name}
          showLabel
        />
      )}
    </div>
  );
}
