<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

// HTTP Basic against the users table, stateless (no session, so no CSRF needed for the JSON API).
class AdminAuth
{
    public function handle(Request $r, Closure $next)
    {
        return Auth::onceBasic() ?: $next($r);
    }
}
