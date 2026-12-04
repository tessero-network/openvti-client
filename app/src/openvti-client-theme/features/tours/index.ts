import { BaseTourID, TourStep, contactOfferTourSteps, contactsTourSteps } from '@bifold/core'

import { credentialOfferTourSteps } from './CredentialOfferTourSteps'
import { credentialsTourSteps } from './CredentialsTourSteps'
import { homeTourSteps } from './HomeTourSteps'
import { proofRequestTourSteps } from './ProofRequestTourSteps'

// to extend, add " | OpenVTIClientTourID" where OpenVTIClientTourID has tour IDs specific to OpenVTI Client
export type TourID = BaseTourID

type Tours = {
  [key in TourID]: TourStep[]
}

const tours: Tours = {
  homeTourSteps,
  credentialsTourSteps,
  credentialOfferTourSteps,
  contactOfferTourSteps,
  proofRequestTourSteps,
  contactsTourSteps,
}

export default tours
