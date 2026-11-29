import React from "react";
import { useTheme, Theme } from "@material-ui/core/styles";
import { Light as ReactSyntaxHighlighter } from "react-syntax-highlighter";
import json from "react-syntax-highlighter/dist/esm/languages/hljs/json";
import styleDark from "react-syntax-highlighter/dist/esm/styles/hljs/atom-one-dark";
import styleLight from "react-syntax-highlighter/dist/esm/styles/hljs/atom-one-light";
import styleDracula from "react-syntax-highlighter/dist/esm/styles/hljs/dracula";

const syntaxStyles = {
  light: styleLight,
  dark: styleDark,
  dracula: styleDracula,
};

interface Props {
  language: string;
  children: string;
  customStyle?: object;
}

ReactSyntaxHighlighter.registerLanguage("json", json);

// Theme aware syntax-highlighter component.
export default function SyntaxHighlighter(props: Props) {
  const theme = useTheme<Theme>();
  return (
    <ReactSyntaxHighlighter
      language={props.language}
      style={syntaxStyles[theme.syntaxPalette]}
      customStyle={props.customStyle}
    >
      {props.children}
    </ReactSyntaxHighlighter>
  );
}
