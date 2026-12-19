import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/shared/ui/Button";
import styles from "./ErrorBoundary.module.css";

type ErrorBoundaryProps = {
  children: ReactNode;
  title: string;
  message: string;
  actionLabel: string;
  onReset?: () => void;
  beforeReload?: (error: Error | undefined) => Promise<void>;
};

type ErrorBoundaryState = {
  hasError: boolean;
  reloading?: boolean;
};

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
  };

  public static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  private reloadCause: Error | undefined;

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    this.reloadCause = error;
    console.error("App crashed in ErrorBoundary", error, errorInfo);
  }

  private reloading = false;

  public componentWillUnmount() {
    this.reloading = false;
  }

  private handleReload = async () => {
    if (this.props.onReset) {
      this.setState({ hasError: false });
      this.props.onReset();
      return;
    }
    if (this.reloading) return;
    this.reloading = true;
    const href = window.location.href;
    if (this.props.beforeReload) {
      this.setState({ reloading: true });
      try {
        await this.props.beforeReload(this.reloadCause);
      } catch {
        // Native reload is still useful if preflight could not run.
      }
    }
    if (!this.reloading) return;
    if (window.location.href !== href) {
      this.reloading = false;
      this.setState({ reloading: false });
      return;
    }
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className={styles.wrap} role="alert" aria-busy={this.state.reloading}>
          <div className={styles.card}>
            <h1 className={styles.title}>{this.props.title}</h1>
            <p className={styles.message}>{this.props.message}</p>
            <Button
              className={styles.button}
              onClick={this.handleReload}
              disabled={this.state.reloading}
            >
              {this.props.actionLabel}
            </Button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
