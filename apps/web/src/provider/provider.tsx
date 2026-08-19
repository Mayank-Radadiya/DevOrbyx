import { ThemeProvider } from "next-themes";
import { AnchoredToastProvider, ToastProvider } from "@/components/ui/toast";

interface ProviderProps {
  children: React.ReactNode;
}

function Provider({ children }: ProviderProps) {
  return (
    <>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
        <ToastProvider>
          <AnchoredToastProvider>{children}</AnchoredToastProvider>
        </ToastProvider>
      </ThemeProvider>
    </>
  );
}

export default Provider;
