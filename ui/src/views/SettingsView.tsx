import React, { useState } from "react";
import { connect, ConnectedProps } from "react-redux";
import Container from "@material-ui/core/Container";
import { makeStyles } from "@material-ui/core/styles";
import Grid from "@material-ui/core/Grid";
import Paper from "@material-ui/core/Paper";
import Typography from "@material-ui/core/Typography";
import Slider from "@material-ui/core/Slider";
import { pollIntervalChange, selectThemeFamily, selectThemeMode } from "../actions/settingsActions";
import { AppState } from "../store";
import FormControl from "@material-ui/core/FormControl";
import InputLabel from "@material-ui/core/InputLabel";
import Select from "@material-ui/core/Select";
import { modeOptions, normalizeThemeFamily, normalizeThemeMode, themeOptions } from "../theme";

const useStyles = makeStyles((theme) => ({
  container: {
    paddingTop: theme.spacing(4),
    paddingBottom: theme.spacing(4),
  },
  paper: {
    padding: theme.spacing(2),
    display: "flex",
    overflow: "auto",
    flexDirection: "column",
  },
  appearanceControls: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))",
    gap: theme.spacing(2),
  },
}));

function mapStateToProps(state: AppState) {
  return {
    pollInterval: state.settings.pollInterval,
    themeMode: state.settings.themeMode,
    themeFamily: state.settings.themeFamily,
  };
}

const mapDispatchToProps = { pollIntervalChange, selectThemeFamily, selectThemeMode };

const connector = connect(mapStateToProps, mapDispatchToProps);

type PropsFromRedux = ConnectedProps<typeof connector>;

function SettingsView(props: PropsFromRedux) {
  const classes = useStyles();

  const [sliderValue, setSliderValue] = useState(props.pollInterval);
  const handleSliderValueChange = (event: any, val: number | number[]) => {
    setSliderValue(val as number);
  };

  const handleSliderValueCommited = (event: any, val: number | number[]) => {
    props.pollIntervalChange(val as number);
  };

  return (
    <Container maxWidth="lg" className={classes.container}>
      <Grid container spacing={3} justifyContent="center">
        <Grid item xs={1} />
        <Grid item xs={6}>
          <Typography variant="h5" color="textPrimary">
            Settings
          </Typography>
        </Grid>
        <Grid item xs={5} />

        <Grid item xs={1} />
        <Grid item xs={6}>
          <Paper className={classes.paper} variant="outlined">
            <Typography color="textPrimary">Polling Interval</Typography>
            <Typography gutterBottom color="textSecondary" variant="subtitle1">
              Web UI will fetch live data with the specified interval
            </Typography>
            <Typography gutterBottom color="textSecondary" variant="subtitle1">
              Currently: Every{" "}
              {sliderValue === 1 ? "second" : `${sliderValue} seconds`}
            </Typography>
            <Slider
              value={sliderValue}
              onChange={handleSliderValueChange}
              onChangeCommitted={handleSliderValueCommited}
              aria-labelledby="continuous-slider"
              valueLabelDisplay="auto"
              step={1}
              marks={true}
              min={2}
              max={20}
            />
          </Paper>
        </Grid>
        <Grid item xs={5} />

        <Grid item xs={12} sm={1} />
        <Grid item xs={12} sm={6}>
          <Paper className={classes.paper} variant="outlined">
            <div className={classes.appearanceControls}>
              <FormControl variant="outlined">
                <InputLabel htmlFor="theme-mode">Mode</InputLabel>
                <Select
                  native
                  inputProps={{ id: "theme-mode" }}
                  value={props.themeMode}
                  onChange={(event) => props.selectThemeMode(normalizeThemeMode(event.target.value))}
                  label="Mode"
                >
                  {modeOptions.map(({ value, label }) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </Select>
              </FormControl>
              <FormControl variant="outlined">
                <InputLabel htmlFor="theme-family">Theme</InputLabel>
                <Select
                  native
                  inputProps={{ id: "theme-family" }}
                  value={props.themeFamily}
                  onChange={(event) => props.selectThemeFamily(normalizeThemeFamily(event.target.value))}
                  label="Theme"
                >
                  {themeOptions.map(({ value, label }) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </Select>
              </FormControl>
            </div>
          </Paper>
        </Grid>
        <Grid item xs={12} sm={5} />
      </Grid>
    </Container>
  );
}

export default connector(SettingsView);
