import { useRef } from 'react'
import { X } from 'lucide-react'
import { Button } from '../components/Button'
import { Library } from '../features/library/Library'
import { Onboarding } from '../features/onboarding/Onboarding'
import { useAppState } from './useAppState'

export function App() {
  const { data, run, error, fail, clearError } = useAppState()
  const test = useRef(false)
  return (
    <>
      {error && (
        <div role="alert" className="toast">
          {error}
          <Button only icon={X} onClick={clearError}>
            Dismiss
          </Button>
        </div>
      )}
      {data &&
        (data.settings.onboarded ? (
          <Library {...{ data, run, fail, test, error, clearError }} />
        ) : (
          <Onboarding
            data={data}
            run={run}
            requestTest={() => {
              test.current = true
            }}
          />
        ))}
    </>
  )
}
