import React from "react";
import { connect, ConnectedProps } from "react-redux";
import clsx from "clsx";
import { BrowserRouter as Router, Switch, Route, useHistory, useLocation } from "react-router-dom";
import { makeStyles, ThemeProvider, useTheme as useMaterialTheme } from "@material-ui/core/styles";
import CssBaseline from "@material-ui/core/CssBaseline";
import AppBar from "@material-ui/core/AppBar";
import Drawer from "@material-ui/core/Drawer";
import Toolbar from "@material-ui/core/Toolbar";
import List from "@material-ui/core/List";
import ListItem from "@material-ui/core/ListItem";
import ListItemIcon from "@material-ui/core/ListItemIcon";
import ListItemText from "@material-ui/core/ListItemText";
import Snackbar from "@material-ui/core/Snackbar";
import SnackbarContent from "@material-ui/core/SnackbarContent";
import IconButton from "@material-ui/core/IconButton";
import Slide from "@material-ui/core/Slide";
import { TransitionProps } from "@material-ui/core/transitions";
import Typography from "@material-ui/core/Typography";
import MenuIcon from "@material-ui/icons/Menu";
import BarChartIcon from "@material-ui/icons/BarChart";
import LayersIcon from "@material-ui/icons/Layers";
import SettingsIcon from "@material-ui/icons/Settings";
import ScheduleIcon from "@material-ui/icons/Schedule";
import FeedbackIcon from "@material-ui/icons/Feedback";
import TimelineIcon from "@material-ui/icons/Timeline";
import DoubleArrowIcon from "@material-ui/icons/DoubleArrow";
import CloseIcon from "@material-ui/icons/Close";
import { AppState } from "./store";
import { connectionFromPath, paths as getPaths, scopeCurrentLocation } from "./paths";
import { connectionKey, setSelectedConnection } from "./api";
import { isDarkTheme, useTheme } from "./theme";
import { closeSnackbar } from "./actions/snackbarActions";
import { listConnectionsAsync, selectConnection } from "./actions/connectionsActions";
import { toggleDrawer } from "./actions/settingsActions";
import ListItemLink from "./components/ListItemLink";
import ConnectionSelector from "./components/ConnectionSelector";
import SchedulersView from "./views/SchedulersView";
import DashboardView from "./views/DashboardView";
import TasksView from "./views/TasksView";
import TaskDetailsView from "./views/TaskDetailsView";
import SettingsView from "./views/SettingsView";
import ServersView from "./views/ServersView";
import RedisInfoView from "./views/RedisInfoView";
import MetricsView from "./views/MetricsView";
import PageNotFoundView from "./views/PageNotFoundView";
import { ReactComponent as Logo } from "./images/logo-color.svg";
import { ReactComponent as LogoDarkTheme } from "./images/logo-white.svg";

const drawerWidth = 220;

const useStyles = makeStyles((theme) => ({
  root: {
    display: "flex",
  },
  toolbar: {
    paddingRight: 24, // keep right padding when drawer closed
  },
  logo: {
    width: 200,
    maxWidth: "45%",
    flexShrink: 0,
  },
  groupedToolbar: {
    [theme.breakpoints.down("xs")]: {
      paddingRight: theme.spacing(1),
    },
  },
  groupedLogo: {
    [theme.breakpoints.down("xs")]: {
      display: "none",
    },
  },
  toolbarIcon: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    padding: "0 8px",
    ...theme.mixins.toolbar,
  },
  appBar: {
    backgroundColor: theme.palette.background.paper,
    zIndex: theme.zIndex.drawer + 1,
  },
  menuButton: {
    marginRight: theme.spacing(1),
    color: theme.palette.text.secondary,
  },
  menuButtonHidden: {
    display: "none",
  },
  drawerPaper: {
    position: "relative",
    whiteSpace: "nowrap",
    width: drawerWidth,
    transition: theme.transitions.create("width", {
      easing: theme.transitions.easing.sharp,
      duration: theme.transitions.duration.enteringScreen,
    }),
    border: "none",
  },
  drawerPaperClose: {
    overflowX: "hidden",
    transition: theme.transitions.create("width", {
      easing: theme.transitions.easing.sharp,
      duration: theme.transitions.duration.leavingScreen,
    }),
    width: theme.spacing(7),
    [theme.breakpoints.up("sm")]: {
      width: theme.spacing(9),
    },
  },
  appBarSpacer: theme.mixins.toolbar,
  mainContainer: {
    display: "flex",
    width: "100vw",
  },
  content: {
    flex: 1,
    height: "100vh",
    overflow: "hidden",
    background: theme.palette.background.paper,
  },
  connectionStatus: {
    padding: theme.spacing(3),
  },
  contentWrapper: {
    height: "100%",
    display: "flex",
    paddingTop: "64px", // app-bar height
    overflow: "scroll",
  },
  sidebarContainer: {
    display: "flex",
    justifyContent: "space-between",
    height: "100%",
    flexDirection: "column",
  },
  listItem: {
    borderTopRightRadius: "24px",
    borderBottomRightRadius: "24px",
  },
}));

function mapStateToProps(state: AppState) {
  return {
    snackbar: state.snackbar,
    connections: state.connections,
    themeMode: state.settings.themeMode,
    themeFamily: state.settings.themeFamily,
    isDrawerOpen: state.settings.isDrawerOpen,
  };
}

const mapDispatchToProps = {
  closeSnackbar,
  listConnectionsAsync,
  selectConnection,
  toggleDrawer,
};

const connector = connect(mapStateToProps, mapDispatchToProps);

function SlideUpTransition(props: TransitionProps) {
  return <Slide {...props} direction="up" />;
}

function App(props: ConnectedProps<typeof connector>) {
  const theme = useTheme(props.themeMode, props.themeFamily);
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Router>
        <AppLayout {...props} />
      </Router>
    </ThemeProvider>
  );
}

function AppLayout(props: ConnectedProps<typeof connector>) {
  const theme = useMaterialTheme();
  const classes = useStyles();
  const history = useHistory();
  // A assinatura acompanha o histórico e a URL bruta preserva os escapes dos links legados.
  useLocation();
  const requested = connectionFromPath();
  const paths = getPaths();
  const routePaths = getPaths(true);
  const { listConnectionsAsync, selectConnection, connections } = props;
  const grouped = connections.connections[0]?.environment !== undefined;
  const logoClass = clsx(classes.logo, grouped && classes.groupedLogo);
  const destination = requested === undefined ? connections.defaultSelection : requested;
  const selected = destination
    ? connections.connections.find(
        ({ name, environment }) => name === destination.name && environment === destination.environment
      ) ?? null
    : null;
  const needsScopedURL = requested === undefined && selected?.environment !== undefined;
  const isSelecting = connections.loading || needsScopedURL || selected !== connections.selected;
  const connectionError = connections.error || "This Redis environment or service is unavailable.";
  const showMetrics =
    window.PROMETHEUS_SERVER_ADDRESS && connections.connections.length === 1;

  React.useEffect(() => {
    listConnectionsAsync();
  }, [listConnectionsAsync]);

  React.useLayoutEffect(() => {
    if (connections.loading) {
      return;
    }
    if (needsScopedURL && selected) {
      history.replace(scopeCurrentLocation(selected));
      return;
    }
    if (selected !== connections.selected) {
      if (selected) {
        setSelectedConnection(selected);
      }
      selectConnection(selected);
    }
  }, [connections.loading, connections.selected, history, needsScopedURL, selectConnection, selected]);

  return (
    <div className={classes.root}>
      <AppBar
        position="absolute"
        className={classes.appBar}
        variant="outlined"
      >
        <Toolbar className={clsx(classes.toolbar, grouped && classes.groupedToolbar)}>
          <IconButton
            edge="start"
            color="inherit"
            aria-label="open drawer"
            onClick={props.toggleDrawer}
            className={classes.menuButton}
          >
            <MenuIcon />
          </IconButton>
          {isDarkTheme(theme) ? (
            <LogoDarkTheme className={logoClass} height={48} />
          ) : (
            <Logo className={logoClass} height={48} />
          )}
          <ConnectionSelector
            connections={connections.connections}
            selected={connections.selected}
          />
        </Toolbar>
      </AppBar>
      <div className={classes.mainContainer}>
        <Drawer
          variant="permanent"
          classes={{
            paper: clsx(
              classes.drawerPaper,
              !props.isDrawerOpen && classes.drawerPaperClose
            ),
          }}
          open={props.isDrawerOpen}
        >
          <Snackbar
            anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
            open={props.snackbar.isOpen}
            autoHideDuration={6000}
            onClose={props.closeSnackbar}
            TransitionComponent={SlideUpTransition}
          >
            <SnackbarContent
              message={props.snackbar.message}
              action={
                <IconButton
                  size="small"
                  aria-label="close"
                  color="inherit"
                  onClick={props.closeSnackbar}
                >
                  <CloseIcon fontSize="small" />
                </IconButton>
              }
            />
          </Snackbar>
          <div className={classes.appBarSpacer} />
          <div className={classes.sidebarContainer}>
            <List>
              <div>
                <ListItemLink
                  to={paths.HOME}
                  primary="Queues"
                  icon={<BarChartIcon />}
                />
                <ListItemLink
                  to={paths.SERVERS}
                  primary="Servers"
                  icon={<DoubleArrowIcon />}
                />
                <ListItemLink
                  to={paths.SCHEDULERS}
                  primary="Schedulers"
                  icon={<ScheduleIcon />}
                />
                <ListItemLink
                  to={paths.REDIS}
                  primary="Redis"
                  icon={<LayersIcon />}
                />
                {showMetrics && (
                  <ListItemLink
                    to={paths.QUEUE_METRICS}
                    primary="Metrics"
                    icon={<TimelineIcon />}
                  />
                )}
              </div>
            </List>
            <List>
              <ListItemLink
                to={paths.SETTINGS}
                primary="Settings"
                icon={<SettingsIcon />}
              />
              <ListItem
                button
                component="a"
                className={classes.listItem}
                href="https://github.com/hibiken/asynqmon/issues"
                target="_blank"
              >
                <ListItemIcon>
                  <FeedbackIcon />
                </ListItemIcon>
                <ListItemText primary="Send Feedback" />
              </ListItem>
            </List>
          </div>
        </Drawer>
        <main className={classes.content}>
          <div className={classes.contentWrapper}>
            {isSelecting || !selected ? (
              <Typography
                className={classes.connectionStatus}
                role={isSelecting ? "status" : "alert"}
                color={isSelecting ? "textSecondary" : "error"}
              >
                {isSelecting ? "Loading Redis environments…" : connectionError}
              </Typography>
            ) : (
              <Switch key={connectionKey(selected)}>
                <Route exact path={routePaths.TASK_DETAILS}>
                  <TaskDetailsView />
                </Route>
                <Route exact path={routePaths.QUEUE_DETAILS}>
                  <TasksView />
                </Route>
                <Route exact path={routePaths.SCHEDULERS}>
                  <SchedulersView />
                </Route>
                <Route exact path={routePaths.SERVERS}>
                  <ServersView />
                </Route>
                <Route exact path={routePaths.REDIS}>
                  <RedisInfoView />
                </Route>
                <Route exact path={routePaths.SETTINGS}>
                  <SettingsView />
                </Route>
                <Route exact path={routePaths.HOME}>
                  <DashboardView />
                </Route>
                {showMetrics && (
                  <Route exact path={routePaths.QUEUE_METRICS}>
                    <MetricsView />
                  </Route>
                )}
                <Route path="*">
                  <PageNotFoundView />
                </Route>
              </Switch>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

export default connector(App);
