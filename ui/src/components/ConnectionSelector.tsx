import React from "react";
import { Link, useHistory } from "react-router-dom";
import Button from "@material-ui/core/Button";
import ButtonGroup from "@material-ui/core/ButtonGroup";
import Chip from "@material-ui/core/Chip";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";
import Autocomplete from "@material-ui/lab/Autocomplete";
import { RedisConnection, RedisSelection } from "../api";
import { connectionHome } from "../paths";

const useStyles = makeStyles((theme) => ({
  root: {
    marginLeft: "auto",
    display: "flex",
    gap: theme.spacing(2),
    overflowX: "auto",
  },
  groupedRoot: {
    marginLeft: "auto",
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    minWidth: 0,
    gap: theme.spacing(2),
    [theme.breakpoints.down("xs")]: {
      flex: 1,
      gap: theme.spacing(1),
    },
  },
  group: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
  },
  groupedEnvironment: {
    maxWidth: "55%",
    overflowX: "auto",
  },
  environmentLabel: {
    [theme.breakpoints.down("xs")]: {
      display: "none",
    },
  },
  serviceSelect: {
    flex: "0 1 240px",
    width: 240,
    minWidth: 112,
    "& input:not(:focus)": {
      textOverflow: "ellipsis",
    },
  },
  serviceOption: {
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    minWidth: 0,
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
  choices: Choice[];
  active?: string;
  showLabel?: boolean;
}

function displayName(value: string): string {
  return value.trim() ? value : JSON.stringify(value);
}

function Name({ value }: { value: string }) {
  const classes = useStyles();
  return (
    <bdi className={classes.name}>{displayName(value)}</bdi>
  );
}

function EnvironmentLinks({ choices, active, showLabel }: LinksProps) {
  const classes = useStyles();
  return (
    <nav
      className={showLabel ? `${classes.group} ${classes.groupedEnvironment}` : classes.group}
      aria-label="Redis environments"
    >
      {showLabel && (
        <Typography variant="body2" className={classes.environmentLabel}>
          Environment
        </Typography>
      )}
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
  const history = useHistory();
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
        <EnvironmentLinks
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
    <div className={classes.groupedRoot}>
      <EnvironmentLinks
        choices={Array.from(environments, ([label, target]) => ({ label, target }))}
        active={selected?.environment}
        showLabel
      />
      {selected && (
        <Autocomplete
          id="redis-service-selector"
          aria-label="Service"
          className={classes.serviceSelect}
          options={services}
          value={selected}
          size="small"
          openOnFocus
          disableClearable
          getOptionSelected={(option, value) => option.name === value.name}
          getOptionLabel={(option) => displayName(option.name)}
          renderOption={(option) => (
            <bdi className={classes.serviceOption}>{displayName(option.name)}</bdi>
          )}
          onChange={(_, target) => {
            if (target.name !== selected.name) {
              history.push(connectionHome(target));
            }
          }}
          renderInput={(params) => (
            <TextField
              {...params}
              label="Service"
              variant="outlined"
              inputProps={{ ...params.inputProps, title: displayName(selected.name) }}
            />
          )}
        />
      )}
    </div>
  );
}
