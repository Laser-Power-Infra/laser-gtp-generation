import { clerkMiddleware } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'

export default clerkMiddleware(async (auth, req) => {
  const { pathname } = req.nextUrl
  const isPublicRoute =
    pathname.startsWith('/sign-in') ||
    pathname.startsWith('/sign-up') ||
    pathname.startsWith('/api/webhooks/clerk') ||
    pathname.startsWith('/api/health')

  if (isPublicRoute) return

  // API calls come from fetch(): a redirect to the sign-in page would hand the caller
  // a page of HTML with status 200. Answer in JSON so the screen can say what happened.
  if (pathname.startsWith('/api/')) {
    const { userId } = await auth()
    if (!userId) {
      return NextResponse.json(
        { error: 'Your login has expired. Reload the page and sign in again.' },
        { status: 401 }
      )
    }
    return
  }

  await auth.protect()
})

export const config = {
  matcher: [
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    '/(api|trpc)(.*)',
    '/__clerk/(.*)',
  ],
}
