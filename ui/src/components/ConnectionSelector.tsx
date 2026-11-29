import React from "react";
import Button from "@material-ui/core/Button";
import ButtonGroup from "@material-ui/core/ButtonGroup";
import Chip from "@material-ui/core/Chip";
import { makeStyles } from "@material-ui/core/styles";
import { RedisConnection } from "../api";
import { environmentHome } from "../paths";

const useStyles = makeStyles((theme) => ({
  root: {
    marginLeft: "auto",
    display: "flex",
    overflowX: "auto",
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
  selected: string;
}

export default function ConnectionSelector({ connections, selected }: Props) {
  const classes = useStyles();
  const label = (name: string) => (
    <bdi className={classes.name}>{name.trim() ? name : JSON.stringify(name)}</bdi>
  );
  if (connections.length <= 1 && selected) {
    return selected === "default" ? null : (
      <div className={classes.root}>
        <Chip size="small" label={label(selected)} />
      </div>
    );
  }
  if (connections.length === 0) {
    return null;
  }

  return (
    <nav className={classes.root} aria-label="Redis environments">
      <ButtonGroup size="small" color="primary">
        {connections.map(({ name }) => (
          <Button
            key={name}
            href={environmentHome(name)}
            aria-current={name === selected ? "true" : undefined}
            className={
              name === selected
                ? `${classes.link} ${classes.current}`
                : classes.link
            }
          >
            {label(name)}
          </Button>
        ))}
      </ButtonGroup>
    </nav>
  );
}
