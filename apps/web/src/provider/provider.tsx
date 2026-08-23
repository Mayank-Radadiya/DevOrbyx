import { ThemeProvider } from "next-themes";
import { ToastProvider } from "@/components/ui/toast";

interface ProviderProps {
  children: React.ReactNode;
}

function Provider({ children }: ProviderProps) {
  return (
    <>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
        <ToastProvider>{children}</ToastProvider>
      </ThemeProvider>
    </>
  );
}

export default Provider;
