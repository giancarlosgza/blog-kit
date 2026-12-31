import { breakpointsBootstrapV5, useBreakpoints } from '@vueuse/core'

/** `isMobile` is true on phones, up to the `sm` breakpoint. */
export function useAppBreakpoints() {
  const isMounted = ref<boolean>(false)
  onMounted(() => {
    isMounted.value = true
  })

  const isSmallScreen = useBreakpoints(breakpointsBootstrapV5).smallerOrEqual('sm')
  // Stays false until mounted, or hydration keeps the server's desktop styles
  const isMobile = computed<boolean>(() => isMounted.value && isSmallScreen.value)

  return { isMobile }
}
